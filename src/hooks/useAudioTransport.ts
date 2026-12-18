import { RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DspMacroState, radioDsp } from '../audio/dspEngine';
import { isMediaStalled, playMedia, seekMedia, waitForMediaReady } from '../audio/mediaOperations';
import { LiveClock, LivePhaseLock, SyncSnapshot } from '../audio/liveSync';
import { IDLE_SYNC } from '../constants/radio';
import { UI_STRINGS, getCurrentLocale } from '../i18n/translations';
import { StreamEdgeCandidate } from '../types/radio';

const STALL_FAILOVER_MS = 12000;
const SEEK_STALL_FAILOVER_MS = 15000;

interface UseAudioTransportParams {
  channelId: string;
  channelIdRef: RefObject<string>;
  anchorChannelRef: RefObject<string>;
  currentSetIdRef: RefObject<string>;
  durationRef: RefObject<number>;
  liveClock: LiveClock;
  fetchInFlightRef: RefObject<boolean>;
  fetchRadioState: (channel: string) => Promise<void>;
  isStateLoaded: boolean;
  stateChannelId: string;
  broadcastSetId: string | number;
  broadcastStreamUrl?: string;
  broadcastStreamUrls?: StreamEdgeCandidate[];
  bands: number[];
  macros: DspMacroState;
  isDspBypassed: boolean;
  enteredRef: RefObject<boolean>;
  bootVisibleRef: RefObject<boolean>;
}

type TransportMode = 'direct' | 'dsp';
type DirectHandoffReason = 'bypass' | 'background' | 'recovery';

function gainToLinear(masterGain: number): number {
  return Math.max(0, Math.min(1, Math.pow(Math.max(0, Math.min(100, masterGain)) / 100, 1.6)));
}

export function useAudioTransport({
  channelId,
  channelIdRef,
  anchorChannelRef,
  currentSetIdRef,
  durationRef,
  liveClock,
  fetchInFlightRef,
  fetchRadioState,
  isStateLoaded,
  stateChannelId,
  broadcastSetId,
  broadcastStreamUrl,
  broadcastStreamUrls,
  bands,
  macros,
  isDspBypassed,
  enteredRef,
  bootVisibleRef,
}: UseAudioTransportParams) {
  // Primary clean native <audio> element: NEVER bound to createMediaElementSource so iOS AVPlayer
  // keeps Lock Screen & background playback alive reliably.
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Dedicated DSP <audio> element: only attached to Web Audio AudioContext when DSP is enabled
  // and the page is visible in the foreground.
  const dspAudioRef = useRef<HTMLAudioElement | null>(null);

  const [streamRevision, setStreamRevision] = useState(0);
  const [dspElementRevision, setDspElementRevision] = useState(0);
  const [activeEdgeIdx, setActiveEdgeIdx] = useState(0);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [isAudioReady, setIsAudioReady] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [syncSnapshot, setSyncSnapshot] = useState<SyncSnapshot>(IDLE_SYNC);
  const [audioBlocked, setAudioBlocked] = useState<boolean>(false);
  const [dspMediaArmed, setDspMediaArmed] = useState<boolean>(false);

  const activeModeRef = useRef<TransportMode>('direct');
  const activeEdgeIdxRef = useRef<number>(0);
  const failoverAttemptsRef = useRef<number>(0);
  const urlRefreshTriedRef = useRef<boolean>(false);
  const stallTimerRef = useRef<number | null>(null);
  const handingOffRef = useRef<boolean>(false);
  const handoffAbortRef = useRef<AbortController | null>(null);
  const directHandoffReasonRef = useRef<DirectHandoffReason | null>(null);
  const playbackAbortRef = useRef<AbortController | null>(null);
  const refreshingUrlRef = useRef<object | null>(null);
  const resumePositionRef = useRef<number | null>(null);
  const playingPositionRef = useRef<{ time: number; since: number } | null>(null);
  const phaseLockRef = useRef<LivePhaseLock | null>(null);
  const playIntentRef = useRef<boolean>(false);
  const transportEpochRef = useRef<number>(0);
  const playInFlightRef = useRef<Promise<boolean> | null>(null);
  const loadingRef = useRef<boolean>(false);
  const audioMetaLoadedRef = useRef<boolean>(false);
  const resumeAfterLoadRef = useRef<boolean>(false);
  const audioLoadedSetRef = useRef<string | null>(null);
  const pauseTimerRef = useRef<number | null>(null);

  const dspStateRef = useRef({ bands, macros, isDspBypassed });
  dspStateRef.current = { bands, macros, isDspBypassed };

  const startPlaybackRef = useRef<() => Promise<boolean>>(async () => false);
  const recoverAudioRef = useRef<(mode: TransportMode, directFailed?: boolean) => void>(() => {});
  const reloadStreamRef = useRef<() => void>(() => {});
  const maybeResumeAfterLoadRef = useRef<() => void>(() => {});
  const handoffToDirectRef = useRef<(reason: DirectHandoffReason) => Promise<boolean>>(async () => false);
  const handoffToDspRef = useRef<() => Promise<void>>(async () => {});

  const lockedEdgesRef = useRef<{ key: string; edges: StreamEdgeCandidate[] } | null>(null);
  const latestEdgeInputsRef = useRef({ broadcastStreamUrl, broadcastStreamUrls });
  latestEdgeInputsRef.current = { broadcastStreamUrl, broadcastStreamUrls };

  const activeStreamKey =
    isStateLoaded && stateChannelId === channelId && broadcastSetId
      ? `${channelId}:${broadcastSetId}:${streamRevision}`
      : '';

  const candidateEdges = useMemo<StreamEdgeCandidate[]>(() => {
    if (!activeStreamKey) {
      lockedEdgesRef.current = null;
      return [];
    }
    if (lockedEdgesRef.current?.key === activeStreamKey) {
      return lockedEdgesRef.current.edges;
    }

    const { broadcastStreamUrl: streamUrl, broadcastStreamUrls: streamUrls } =
      latestEdgeInputsRef.current;
    let edges: StreamEdgeCandidate[];
    if (Array.isArray(streamUrls) && streamUrls.length > 0) {
      edges = streamUrls.map((edge) => {
        if (edge.url.startsWith('/api/radio/stream/')) {
          const url = new URL(edge.url, window.location.origin);
          url.searchParams.set('set', String(broadcastSetId));
          url.searchParams.set('load', String(streamRevision));
          return { ...edge, url: url.pathname + url.search };
        }
        return edge;
      });
    } else if (streamUrl && (streamUrl.startsWith('https://') || streamUrl.startsWith('http://'))) {
      edges = [{ id: 'primary', region: 'EDGE', url: streamUrl }];
    } else {
      edges = [
        {
          id: 'origin',
          region: 'LOCAL',
          url: `/api/radio/stream/${channelId}?set=${encodeURIComponent(String(broadcastSetId))}&load=${streamRevision}`,
        },
      ];
    }
    if ((!Array.isArray(streamUrls) || edges.length > 1) && !edges.some((edge) => edge.id === 'origin')) {
      edges.push({
        id: 'origin', region: 'LOCAL',
        url: `/api/radio/stream/${channelId}?set=${encodeURIComponent(String(broadcastSetId))}&origin=1`,
      });
    }
    lockedEdgesRef.current = { key: activeStreamKey, edges };
    return edges;
  }, [activeStreamKey, channelId, broadcastSetId, streamRevision]);

  const candidateEdgesRef = useRef<StreamEdgeCandidate[]>(candidateEdges);
  candidateEdgesRef.current = candidateEdges;

  // Reset failover state when channel or set changes.
  useEffect(() => {
    activeEdgeIdxRef.current = 0;
    failoverAttemptsRef.current = 0;
    urlRefreshTriedRef.current = false;
    setActiveEdgeIdx(0);
  }, [channelId, broadcastSetId]);

  const clampedEdgeIdx =
    candidateEdges.length > 0 ? activeEdgeIdx % candidateEdges.length : 0;
  activeEdgeIdxRef.current = clampedEdgeIdx;

  const activeEdge = candidateEdges[clampedEdgeIdx] || null;
  const audioSource = activeEdge?.url;

  const dspAudioSource = !isDspBypassed || dspMediaArmed ? audioSource : undefined;
  const audioSourceRef = useRef(audioSource);
  audioSourceRef.current = audioSource;

  const cancelHandoff = useCallback(() => {
    const owner = handoffAbortRef.current;
    if (!owner) return;
    owner.abort();
    handoffAbortRef.current = null;
    directHandoffReasonRef.current = null;
    handingOffRef.current = false;
    const active = activeModeRef.current;
    (active === 'direct' ? dspAudioRef.current : audioRef.current)?.pause();
    radioDsp.setPlaybackIntent(active === 'dsp' && playIntentRef.current);
  }, []);

  const invalidateTransport = useCallback(() => {
    ++transportEpochRef.current;
    cancelHandoff();
    playbackAbortRef.current?.abort();
    playbackAbortRef.current = null;
    playInFlightRef.current = null;
    if (stallTimerRef.current !== null) window.clearTimeout(stallTimerRef.current);
    stallTimerRef.current = null;
    playingPositionRef.current = null;
    phaseLockRef.current?.reset();
  }, [cancelHandoff]);

  useEffect(() => {
    const direct = audioRef.current;
    const dsp = dspAudioRef.current;
    return () => {
      invalidateTransport();
      direct?.pause();
      dsp?.pause();
      radioDsp.dispose();
    };
  }, [invalidateTransport]);

  const getActiveAudio = useCallback((): HTMLAudioElement | null => {
    if (activeModeRef.current === 'dsp' && dspAudioRef.current) {
      return dspAudioRef.current;
    }
    return audioRef.current;
  }, []);

  // Configure iOS AudioSession playback category as early as possible.
  useEffect(() => {
    radioDsp.requestPlaybackAudioSession();
  }, []);

  // Sync direct <audio> volume whenever masterGain changes.
  useEffect(() => {
    const direct = audioRef.current;
    if (direct) {
      direct.volume = gainToLinear(macros.masterGain);
    }
  }, [macros.masterGain]);

  useEffect(() => {
    const lock = new LivePhaseLock({
      getAudio: () => handingOffRef.current || loadingRef.current || !liveClock.hasEstimate() ? null : getActiveAudio(),
      getTargetSec: () => liveClock.getTargetSec(),
      getDurationSec: () => durationRef.current,
      onChange: setSyncSnapshot,
    });
    phaseLockRef.current = lock;
    lock.start();
    return () => {
      lock.stop();
      phaseLockRef.current = null;
    };
  }, [liveClock, durationRef, getActiveAudio]);

  useEffect(() => {
    return () => {
      if (pauseTimerRef.current !== null) {
        window.clearTimeout(pauseTimerRef.current);
      }
    };
  }, []);

  const syncElementToLiveClock = useCallback(
    (audio: HTMLAudioElement | null) => {
      if (!audio) return;
      if (!liveClock.hasEstimate() || anchorChannelRef.current !== channelIdRef.current) {
        return;
      }
      const mediaDuration =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Infinity;
      const limit = Math.min(durationRef.current, mediaDuration) - 0.5;
      const target = Math.max(0, Math.min(liveClock.getTargetSec(), limit));
      // Avoid clearing an already-buffered seek position if we are already close to live.
      if (audio.readyState >= 1 && Math.abs(audio.currentTime - target) < 2.0) {
        return;
      }
      try {
        audio.currentTime = target;
      } catch {
        // metadata not ready; phase lock will align once playing
      }
    },
    [liveClock, anchorChannelRef, channelIdRef, durationRef]
  );

  const syncAudioToLiveClock = useCallback(() => {
    syncElementToLiveClock(getActiveAudio());
  }, [getActiveAudio, syncElementToLiveClock]);

  const startPlayback = useCallback((): Promise<boolean> => {
    const direct = audioRef.current;
    const source = audioSourceRef.current;
    if (!direct || !source || !enteredRef.current) return Promise.resolve(false);
    if (playInFlightRef.current) return playInFlightRef.current;

    invalidateTransport();
    const controller = new AbortController();
    playbackAbortRef.current = controller;
    const { signal } = controller;
    const expected = new URL(source, window.location.href).href;
    playIntentRef.current = true;
    if (pauseTimerRef.current !== null) window.clearTimeout(pauseTimerRef.current);
    pauseTimerRef.current = null;
    radioDsp.requestPlaybackAudioSession();

    const dsp = dspAudioRef.current;
    const useDsp = dsp && !dspStateRef.current.isDspBypassed && !document.hidden &&
      dsp.src === expected && dsp.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      radioDsp.initAndAttach(dsp);
    const savedTime = resumePositionRef.current;
    const run = async () => {
      let target = useDsp ? dsp : direct;
      activeModeRef.current = useDsp ? 'dsp' : 'direct';
      const align = (audio: HTMLAudioElement) => {
        if (savedTime === null) syncElementToLiveClock(audio);
        else seekMedia(audio, savedTime);
      };
      const buffered = async (audio: HTMLAudioElement) => {
        if (!(await waitForMediaReady(audio, () => !audio.seeking && audio.readyState >= 3, signal))) {
          throw new Error('Audio seek timed out');
        }
      };
      try {
        if (useDsp) {
          direct.pause();
          radioDsp.setPlaybackIntent(true);
          radioDsp.setBands(dspStateRef.current.bands);
          radioDsp.setMacros(dspStateRef.current.macros);
          radioDsp.setBypass(false);
          const context = radioDsp.resume(true);
          dsp.muted = true;
          dsp.volume = 1;
          try {
            align(dsp);
            const [running] = await Promise.all([context, playMedia(dsp, signal, 4500), buffered(dsp)]);
            signal.throwIfAborted();
            if (!running || document.hidden || dspStateRef.current.isDspBypassed) {
              throw new Error('DSP unavailable');
            }
            dsp.muted = false;
          } catch (error) {
            signal.throwIfAborted();
            dsp.pause();
            activeModeRef.current = 'direct';
            target = direct;
          }
        }
        if (target === direct) {
          dsp?.pause();
          radioDsp.setPlaybackIntent(false);
          if (direct.src !== expected) direct.src = source;
          direct.volume = gainToLinear(dspStateRef.current.macros.masterGain);
          const needsMetadata = direct.readyState < HTMLMediaElement.HAVE_METADATA;
          direct.muted = true;
          if (!needsMetadata) align(direct);
          const playing = playMedia(direct, signal);
          const tune = async () => {
            if (needsMetadata) {
              const ready = await waitForMediaReady(direct, () => direct.readyState >= 1, signal);
              signal.throwIfAborted();
              if (!ready) throw new Error('Audio metadata unavailable');
              align(direct);
            }
            await buffered(direct);
          };
          await Promise.all([playing, tune()]);
          signal.throwIfAborted();
          direct.muted = false;
        }
        signal.throwIfAborted();
        if (target.paused) throw new Error('Playback paused');
        resumePositionRef.current = null;
        loadingRef.current = false;
        setIsPlaying(true);
        setAudioBlocked(false);
        if (target === direct && !useDsp) void handoffToDspRef.current();
        return true;
      } catch (error) {
        if (signal.aborted) return false;
        loadingRef.current = false;
        if ((error as Error)?.name === 'NotAllowedError') {
          playIntentRef.current = false;
          radioDsp.setPlaybackIntent(false);
          target.pause();
          setIsPlaying(false);
          setAudioBlocked(true);
        } else {
          recoverAudioRef.current(activeModeRef.current);
        }
        return false;
      }
    };
    const attempt = run().finally(() => {
      if (playInFlightRef.current === attempt) {
        playInFlightRef.current = null;
        playbackAbortRef.current = null;
        controller.abort();
      }
    });
    playInFlightRef.current = attempt;
    return attempt;
  }, [enteredRef, invalidateTransport, syncElementToLiveClock]);

  const handoffToDirect = useCallback(async (reason: DirectHandoffReason): Promise<boolean> => {
    const direct = audioRef.current;
    const dspAudio = dspAudioRef.current;
    if (!direct || !dspAudio || activeModeRef.current !== 'dsp' ||
        !playIntentRef.current) return false;
    if (handoffAbortRef.current) {
      // A mandatory switch can take ownership of an already running manual switch.
      if (directHandoffReasonRef.current === 'bypass' && reason !== 'bypass') {
        directHandoffReasonRef.current = reason;
      }
      return false;
    }

    const controller = new AbortController();
    handoffAbortRef.current = controller;
    directHandoffReasonRef.current = reason;
    handingOffRef.current = true;
    phaseLockRef.current?.reset();
    const { signal } = controller;
    const fromTime = Number.isFinite(dspAudio.currentTime) && dspAudio.currentTime > 0
      ? dspAudio.currentTime : liveClock.getTargetSec();
    direct.volume = gainToLinear(dspStateRef.current.macros.masterGain);
    direct.muted = true;
    try {
      const playing = playMedia(direct, signal);
      // Attach a rejection handler while waiting independently for a cold element's metadata.
      void playing.catch(() => controller.abort());
      if (!(await waitForMediaReady(direct, () => direct.readyState >= 1, signal))) return false;
      seekMedia(direct, fromTime);
      const [ready] = await Promise.all([
        waitForMediaReady(direct, () => !direct.seeking && direct.readyState >= 3, signal),
        playing,
      ]);
      if (!ready || signal.aborted || direct.paused) return false;
      activeModeRef.current = 'direct';
      dspAudio.pause();
      radioDsp.setPlaybackIntent(false);
      direct.muted = false;
      setAudioBlocked(false);
      setIsPlaying(true);
      return true;
    } catch {
      return false;
    } finally {
      if (handoffAbortRef.current === controller) {
        const completedReason = directHandoffReasonRef.current;
        handoffAbortRef.current = null;
        directHandoffReasonRef.current = null;
        handingOffRef.current = false;
        controller.abort();
        if (activeModeRef.current === 'direct' && completedReason === 'background' && !document.hidden &&
            !dspStateRef.current.isDspBypassed) {
          void handoffToDspRef.current();
        }
        if (activeModeRef.current === 'dsp') {
          direct.pause();
          if (!radioDsp.isRunning() || dspAudio.error || dspAudio.paused) recoverAudioRef.current('dsp', true);
        }
      }
    }
  }, [liveClock]);

  const handoffToDsp = useCallback(async () => {
    const direct = audioRef.current;
    const dspAudio = dspAudioRef.current;
    const source = audioSourceRef.current;
    if (!direct || !dspAudio || !source || document.hidden || dspStateRef.current.isDspBypassed ||
        activeModeRef.current !== 'direct' || !playIntentRef.current || direct.paused || handoffAbortRef.current) return;

    const controller = new AbortController();
    handoffAbortRef.current = controller;
    handingOffRef.current = true;
    phaseLockRef.current?.reset();
    const { signal } = controller;
    const isCurrent = () => !signal.aborted && !document.hidden && !dspStateRef.current.isDspBypassed &&
      playIntentRef.current && audioSourceRef.current === source && !direct.paused;
    try {
      setDspMediaArmed(true);
      const expected = new URL(source, window.location.href).href;
      if (dspAudio.src !== expected) dspAudio.src = source;
      if (!(await waitForMediaReady(dspAudio, () => dspAudio.readyState >= 1, signal)) || !isCurrent()) return;

      if (!radioDsp.initAndAttach(dspAudio)) return;
      radioDsp.setPlaybackIntent(true);
      radioDsp.setBands(dspStateRef.current.bands);
      radioDsp.setMacros(dspStateRef.current.macros);
      radioDsp.setBypass(false);
      const context = radioDsp.resume(false);
      dspAudio.muted = true;
      dspAudio.volume = 1;
      seekMedia(dspAudio, direct.currentTime || liveClock.getTargetSec());
      if (!(await waitForMediaReady(dspAudio, () => !dspAudio.seeking && dspAudio.readyState >= 3, signal)) ||
          !isCurrent()) return;
      const [running] = await Promise.all([context, playMedia(dspAudio, signal, 4500)]);
      if (!running || !isCurrent() || dspAudio.paused) return;
      activeModeRef.current = 'dsp';
      direct.pause();
      dspAudio.muted = false;
      setAudioBlocked(false);
      setIsPlaying(true);
    } catch {
      // The direct element remains active while DSP is being prepared.
    } finally {
      if (handoffAbortRef.current === controller) {
        handoffAbortRef.current = null;
        handingOffRef.current = false;
        if (activeModeRef.current === 'direct') {
          dspAudio.pause();
          radioDsp.setPlaybackIntent(false);
        }
      }
    }
  }, [liveClock]);

  handoffToDirectRef.current = handoffToDirect;
  handoffToDspRef.current = handoffToDsp;

  // React to live DSP Bypass toggle while playing in foreground.
  useEffect(() => {
    if (!playIntentRef.current || !enteredRef.current) {
      if (isDspBypassed) {
        activeModeRef.current = 'direct';
      }
      return;
    }
    if (isDspBypassed) {
      if (activeModeRef.current === 'direct') cancelHandoff();
      if (activeModeRef.current === 'dsp') {
        void handoffToDirect('bypass');
      }
    } else if (!document.hidden) {
      if (directHandoffReasonRef.current === 'bypass') cancelHandoff();
      if (activeModeRef.current === 'direct') void handoffToDsp();
    }
  }, [isDspBypassed, enteredRef, handoffToDirect, handoffToDsp, cancelHandoff]);

  const pausePlayback = useCallback(() => {
    const direct = audioRef.current;
    const dspAudio = dspAudioRef.current;
    invalidateTransport();
    const epoch = transportEpochRef.current;
    playIntentRef.current = false;
    resumeAfterLoadRef.current = false;
    radioDsp.setPlaybackIntent(false);
    setIsPlaying(false);
    setAudioBlocked(false);
    phaseLockRef.current?.reset();

    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }

    // Background tabs get throttled timers (and may be frozen right after a lock-screen tap): pause at once.
    if (document.visibilityState === 'hidden' || activeModeRef.current === 'direct') {
      direct?.pause();
      dspAudio?.pause();
      return;
    }

    // 15 ms fade-out first for DSP path so the pause does not click; a new play() in between cancels the pause.
    radioDsp.fadeOut(15);
    pauseTimerRef.current = window.setTimeout(() => {
      pauseTimerRef.current = null;
      if (transportEpochRef.current === epoch) {
        direct?.pause();
        dspAudio?.pause();
      }
    }, 20);
  }, [invalidateTransport]);

  const reloadStream = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    loadingRef.current = true;
    invalidateTransport();
    refreshingUrlRef.current = null;
    resumePositionRef.current = null;
    activeModeRef.current = 'direct';
    radioDsp.setPlaybackIntent(false);
    audio.pause();
    dspAudioRef.current?.pause();
    setIsPlaying(false);
    audioMetaLoadedRef.current = false;
    audioLoadedSetRef.current = null;
    resumeAfterLoadRef.current = playIntentRef.current;
    phaseLockRef.current?.reset();
    setIsAudioReady(false);
    setAudioError('');
    setStreamRevision((value) => value + 1);
  }, [invalidateTransport]);

  /** Re-starts playback after a channel switch / set rollover once the new stream and clock are ready. */
  const maybeResumeAfterLoad = useCallback(() => {
    if (refreshingUrlRef.current || !resumeAfterLoadRef.current || !audioMetaLoadedRef.current) {
      return;
    }
    if (anchorChannelRef.current !== channelIdRef.current) {
      return;
    }
    const direct = audioRef.current;
    const expectedHref = audioSource ? new URL(audioSource, window.location.href).href : '';
    if (refreshingUrlRef.current || !direct || !expectedHref || direct.src !== expectedHref ||
        direct.readyState < HTMLMediaElement.HAVE_METADATA || direct.error) {
      return;
    }
    resumeAfterLoadRef.current = false;
    loadingRef.current = false;
    void startPlaybackRef.current();
  }, [anchorChannelRef, channelIdRef, audioSource]);

  const prepareForChannelSwitch = useCallback(() => {
    loadingRef.current = true;
    invalidateTransport();
    refreshingUrlRef.current = null;
    resumePositionRef.current = null;
    handingOffRef.current = true;
    if (dspAudioRef.current) {
      if (!dspAudioRef.current.paused) {
        dspAudioRef.current.pause();
      }
      dspAudioRef.current.removeAttribute('src');
      dspAudioRef.current.load();
    }
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    handingOffRef.current = false;
    activeModeRef.current = 'direct';
    radioDsp.setPlaybackIntent(false);
    setIsPlaying(false);
    audioMetaLoadedRef.current = false;
    audioLoadedSetRef.current = null;
    resumeAfterLoadRef.current = playIntentRef.current;
    phaseLockRef.current?.reset();
    setIsAudioReady(false);
    setAudioError('');
  }, [invalidateTransport]);

  const onBroadcastSynced = useCallback((setKey: string) => {
    if (audioMetaLoadedRef.current) {
      if (audioLoadedSetRef.current === null) {
        audioLoadedSetRef.current = setKey;
      } else if (audioLoadedSetRef.current !== setKey) {
        reloadStreamRef.current();
        return;
      }
    }
    maybeResumeAfterLoadRef.current();
  }, []);

  startPlaybackRef.current = startPlayback;
  reloadStreamRef.current = reloadStream;
  maybeResumeAfterLoadRef.current = maybeResumeAfterLoad;

  const togglePlay = useCallback(async () => {
    if (playIntentRef.current) {
      pausePlayback();
    } else {
      await startPlayback();
    }
  }, [pausePlayback, startPlayback]);

  const handleResyncLive = useCallback(async () => {
    const epoch = transportEpochRef.current;
    await fetchRadioState(channelIdRef.current);
    if (epoch !== transportEpochRef.current) return;
    const active = getActiveAudio();
    if (active && playIntentRef.current && !active.paused) {
      await phaseLockRef.current?.forceResync();
    } else {
      await startPlayback();
    }
  }, [channelIdRef, fetchRadioState, getActiveAudio, startPlayback]);

  const forceResync = useCallback(() => {
    void phaseLockRef.current?.forceResync();
  }, []);

  const prepareAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !audioSource) {
      return;
    }
    radioDsp.requestPlaybackAudioSession();
    audio.muted = true;
    const epoch = transportEpochRef.current;
    void audio.play().catch(() => {
      if (epoch === transportEpochRef.current && audioSourceRef.current === audioSource) setNeedsGesture(true);
    });
  }, [audioSource]);

  const rollbackBootAudio = useCallback(() => {
    const direct = audioRef.current;
    const dspAudio = dspAudioRef.current;
    invalidateTransport();
    playIntentRef.current = false;
    resumeAfterLoadRef.current = false;
    radioDsp.setPlaybackIntent(false);
    if (direct) {
      direct.muted = true;
      direct.pause();
    }
    if (dspAudio) {
      dspAudio.muted = true;
      dspAudio.pause();
    }
  }, [invalidateTransport]);

  const handleAudioLoadedMetadata = useCallback(() => {
    const direct = audioRef.current;
    const expectedHref = audioSource ? new URL(audioSource, window.location.href).href : '';
    if (refreshingUrlRef.current || !direct || !expectedHref || direct.src !== expectedHref ||
        direct.readyState < HTMLMediaElement.HAVE_METADATA || direct.error) {
      return;
    }
    audioMetaLoadedRef.current = true;
    audioLoadedSetRef.current =
      anchorChannelRef.current === channelIdRef.current
        ? currentSetIdRef.current || null
        : null;
    if (resumeAfterLoadRef.current) {
      maybeResumeAfterLoadRef.current();
      return;
    }
    loadingRef.current = false;
    syncAudioToLiveClock();
  }, [anchorChannelRef, channelIdRef, currentSetIdRef, syncAudioToLiveClock, audioSource]);

  const handleAudioPlay = useCallback(
    (sourceMode: TransportMode = 'direct') => {
      if (handingOffRef.current || loadingRef.current || playInFlightRef.current) {
        return;
      }
      if (!enteredRef.current || (bootVisibleRef.current && !playIntentRef.current)) {
        return;
      }
      if (sourceMode !== activeModeRef.current) {
        return;
      }
      const element = sourceMode === 'dsp' ? dspAudioRef.current : audioRef.current;
      if (playIntentRef.current || !element || element.paused || element.muted) return;
      // Resumed by the system (iOS Lock Screen play button, AirPods tap, interruption ended).
      activeModeRef.current = sourceMode;
      playIntentRef.current = true;
      radioDsp.requestPlaybackAudioSession();
      if (sourceMode === 'direct') {
        const direct = audioRef.current;
        if (direct) {
          direct.muted = false;
          direct.volume = gainToLinear(dspStateRef.current.macros.masterGain);
        }
        setAudioBlocked(false);
        setIsPlaying(true);
        return;
      }
      radioDsp.setPlaybackIntent(true);
      const epoch = transportEpochRef.current;
      void radioDsp.resume(document.visibilityState !== 'hidden').then((running) => {
        if (
          epoch !== transportEpochRef.current ||
          !playIntentRef.current ||
          dspAudioRef.current?.paused
        ) {
          return;
        }
        setIsPlaying(running);
        setAudioBlocked(!running);
      });
    },
    [bootVisibleRef, enteredRef]
  );

  const handleAudioPause = useCallback((sourceMode: TransportMode = 'direct') => {
    if (handingOffRef.current || loadingRef.current || playInFlightRef.current) {
      return;
    }
    if (sourceMode !== activeModeRef.current) {
      return;
    }
    const active = sourceMode === 'dsp' ? dspAudioRef.current : audioRef.current;
    if (!active?.paused || active.ended || active.error || !playIntentRef.current) {
      return;
    }
    // A pause nobody asked for (phone call, headset unplugged, lock-screen pause): reflect it honestly.
    invalidateTransport();
    resumeAfterLoadRef.current = false;
    playIntentRef.current = false;
    radioDsp.setPlaybackIntent(false);
    setIsPlaying(false);
  }, [invalidateTransport]);

  const prepareRecovery = useCallback(() => {
    const active = getActiveAudio();
    if (resumePositionRef.current === null && active && active.currentTime > 0) {
      resumePositionRef.current = active.currentTime;
    }
    invalidateTransport();
    loadingRef.current = true;
    audioMetaLoadedRef.current = false;
    resumeAfterLoadRef.current = playIntentRef.current;
    activeModeRef.current = 'direct';
    radioDsp.setPlaybackIntent(false);
    dspAudioRef.current?.pause();
    audioRef.current?.pause();
    phaseLockRef.current?.reset();
    setIsPlaying(false);
    setAudioError('');
  }, [getActiveAudio, invalidateTransport]);

  const loadedSourceRef = useRef({ source: audioSource, revision: streamRevision });
  useEffect(() => {
    const previous = loadedSourceRef.current;
    loadedSourceRef.current = { source: audioSource, revision: streamRevision };
    if (audioSource && previous.source === audioSource && previous.revision !== streamRevision) {
      audioRef.current?.load();
      dspAudioRef.current?.load();
    }
  }, [audioSource, streamRevision]);

  const recoverAudio = useCallback((mode: TransportMode, directFailed = false) => {
    if (activeModeRef.current !== mode || refreshingUrlRef.current) return;
    if (mode === 'dsp' && !directFailed && playIntentRef.current) {
      void handoffToDirectRef.current('recovery');
      return;
    }

    const edges = candidateEdgesRef.current;
    if (failoverAttemptsRef.current < edges.length - 1) {
      const nextIdx = (activeEdgeIdxRef.current + 1) % edges.length;
      const nextEdge = edges[nextIdx];
      if (nextEdge?.url) {
        prepareRecovery();
        failoverAttemptsRef.current += 1;
        activeEdgeIdxRef.current = nextIdx;
        setActiveEdgeIdx(nextIdx);
        const direct = audioRef.current;
        if (direct && document.hidden && playIntentRef.current) {
          audioSourceRef.current = nextEdge.url;
          direct.src = nextEdge.url;
          void startPlaybackRef.current();
        }
        return;
      }
    }

    if (!urlRefreshTriedRef.current && edges.length > 0) {
      prepareRecovery();
      urlRefreshTriedRef.current = true;
      const refresh = {};
      refreshingUrlRef.current = refresh;
      const set = currentSetIdRef.current;
      const channel = channelIdRef.current;
      void fetchRadioState(channel).finally(() => {
        if (refreshingUrlRef.current !== refresh || channel !== channelIdRef.current) return;
        refreshingUrlRef.current = null;
        if (set !== currentSetIdRef.current) resumePositionRef.current = null;
        failoverAttemptsRef.current = 0;
        activeEdgeIdxRef.current = 0;
        setActiveEdgeIdx(0);
        setStreamRevision((value) => value + 1);
      }).catch(() => {});
      return;
    }

    prepareRecovery();
    loadingRef.current = false;
    resumeAfterLoadRef.current = false;
    resumePositionRef.current = null;
    playIntentRef.current = false;
    setIsAudioReady(false);
    setAudioError(UI_STRINGS[getCurrentLocale()].errors.audioLoadFailed);
  }, [channelIdRef, currentSetIdRef, fetchRadioState, prepareRecovery]);
  recoverAudioRef.current = recoverAudio;

  const handleAudioError = useCallback((mode: TransportMode = 'direct') => {
    const audio = mode === 'dsp' ? dspAudioRef.current : audioRef.current;
    const source = audioSourceRef.current;
    if (mode === 'dsp' && playInFlightRef.current) return;
    if (audio?.error && source && audio.src === new URL(source, window.location.href).href) recoverAudio(mode);
  }, [recoverAudio]);

  useEffect(() => {
    const direct = audioRef.current;
    if (!direct || !audioSource || !resumeAfterLoadRef.current || refreshingUrlRef.current) return;
    const controller = new AbortController();
    const epoch = transportEpochRef.current;
    void waitForMediaReady(direct, () => direct.readyState >= 1, controller.signal, STALL_FAILOVER_MS)
      .then((ready) => {
        if (controller.signal.aborted || epoch !== transportEpochRef.current ||
            !resumeAfterLoadRef.current || !playIntentRef.current) return;
        if (!ready) recoverAudio('direct');
        else {
          audioMetaLoadedRef.current = true;
          maybeResumeAfterLoadRef.current();
        }
      });
    return () => controller.abort();
  }, [audioSource, recoverAudio]);

  const handleAudioEnded = useCallback(
    (sourceMode: TransportMode = 'direct') => {
      const audio = sourceMode === 'dsp' ? dspAudioRef.current : audioRef.current;
      if (sourceMode !== activeModeRef.current || !audio?.ended || !playIntentRef.current) return;
      // The set finished (foreground OR iPhone Lock Screen background): reload stream for next set.
      resumeAfterLoadRef.current = playIntentRef.current;
      if (document.visibilityState === 'hidden') {
        activeModeRef.current = 'direct';
      }
      const epoch = transportEpochRef.current;
      void fetchRadioState(channelIdRef.current).then(() => {
        if (epoch === transportEpochRef.current && audioMetaLoadedRef.current) {
          reloadStreamRef.current();
        }
      }).catch(() => {});
    },
    [channelIdRef, fetchRadioState]
  );

  // iOS / Android Web Audio policy resilience (only relevant when DSP mode is active).
  useEffect(() => {
    return radioDsp.subscribe((event) => {
      if (event === 'closed') {
        if (activeModeRef.current === 'dsp' && playIntentRef.current) {
          void handoffToDirectRef.current('recovery').finally(() => setDspElementRevision((revision) => revision + 1));
        } else {
          cancelHandoff();
          setDspElementRevision((revision) => revision + 1);
        }
        return;
      }
      if (activeModeRef.current !== 'dsp') return;
      if (event === 'background-suspended') {
        // Screen locked while DSP was active: seamlessly hand off to native <audio> without faking pause!
        if (playIntentRef.current) {
          void handoffToDirectRef.current('background');
        }
        return;
      }
      setAudioBlocked(event === 'blocked');
      if (event === 'blocked') {
        if (document.visibilityState === 'hidden' && playIntentRef.current) {
          void handoffToDirectRef.current('background');
        } else {
          setIsPlaying(false);
        }
      } else if (
        enteredRef.current &&
        playIntentRef.current &&
        dspAudioRef.current &&
        !dspAudioRef.current.paused
      ) {
        setIsPlaying(true);
      }
    });
  }, [enteredRef, cancelHandoff]);

  // Lock-screen & foreground lifecycle:
  // - Going hidden: NEVER seek, NEVER zero fadeGainNode, NEVER call radioDsp.resume(fadeIn).
  //   If DSP was active, immediately hand off to the clean native <audio> element!
  // - Returning visible: re-anchor live clock, recover if OS paused playback, and restore DSP if enabled.
  useEffect(() => {
    const onEnterBackground = () => {
      // Stop timer-driven rate nudges cleanly without touching currentTime.
      phaseLockRef.current?.checkNow();
      if (activeModeRef.current === 'direct') cancelHandoff();
      if (playIntentRef.current && activeModeRef.current === 'dsp') {
        void handoffToDirectRef.current('background');
      }
    };

    const recoverForeground = async () => {
      if (!playIntentRef.current) {
        return;
      }
      if (!fetchInFlightRef.current) {
        void fetchRadioState(channelIdRef.current);
      }
      const active = getActiveAudio();
      if (!active) {
        return;
      }
      if (active.paused && !active.ended && !loadingRef.current) {
        await startPlaybackRef.current();
        return;
      }
      if (activeModeRef.current === 'direct') {
        setAudioBlocked(false);
        setIsPlaying(!active.paused);
        phaseLockRef.current?.checkNow();
        if (!dspStateRef.current.isDspBypassed) {
          void handoffToDspRef.current();
        }
      } else {
        const epoch = transportEpochRef.current;
        const running = await radioDsp.resume(false);
        if (!playIntentRef.current || epoch !== transportEpochRef.current || activeModeRef.current !== 'dsp') {
          return;
        }
        if (!running) {
          void handoffToDirectRef.current('recovery');
          return;
        }
        setAudioBlocked(false);
        setIsPlaying(!active.paused);
        phaseLockRef.current?.checkNow();
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        onEnterBackground();
      } else {
        void recoverForeground();
      }
    };
    const onPageHide = () => onEnterBackground();
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        void recoverForeground();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [channelIdRef, fetchInFlightRef, fetchRadioState, getActiveAudio, cancelHandoff]);

  // A browser can suspend preload until a tap. Offer the gesture then, but
  // count audio as loaded only once the current stream can actually play.
  useEffect(() => {
    const audio = audioRef.current;
    setIsAudioReady(false);
    setNeedsGesture(false);
    if (!audio || !audioSource) return;
    const expected = new URL(audioSource, window.location.href).href;
    let ready = false;
    const check = () => {
      if (ready || audio.error || audio.src !== expected || audio.seeking) return;
      if (audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;
      ready = true;
      setIsAudioReady(true);
      setNeedsGesture(false);
      setAudioError('');
    };
    const offerTap = () => {
      if (!ready && bootVisibleRef.current && !audio.error) setNeedsGesture(true);
    };
    const events = ['loadeddata', 'canplay', 'playing', 'seeked', 'progress'] as const;
    events.forEach((name) => audio.addEventListener(name, check));
    audio.addEventListener('suspend', offerTap);
    document.addEventListener('visibilitychange', check);
    const timer = window.setTimeout(offerTap, 1800);
    check();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      audio.removeEventListener('suspend', offerTap);
      events.forEach((name) => audio.removeEventListener(name, check));
    };
  }, [audioSource, bootVisibleRef]);

  // Stall watchdog: if active stream stalls/buffers for > 3.5s without advancing currentTime,
  // seamlessly fail over to the backup media edge (FI <-> PL) while LivePhaseLock preserves phase.
  useEffect(() => {
    const direct = audioRef.current;
    const dsp = dspAudioRef.current;
    if (!direct && !dsp) {
      return;
    }

    const clearStallTimer = () => {
      if (stallTimerRef.current !== null) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
    };

    const onProgress = (mode: TransportMode) => {
      if (mode !== activeModeRef.current) return;
      const el = mode === 'dsp' ? dsp : direct;
      if (!el || el.paused || el.seeking || el.readyState < 3 || !playIntentRef.current ||
          handingOffRef.current || loadingRef.current || playInFlightRef.current) return;
      const last = playingPositionRef.current;
      if (!last || el.currentTime < last.time) {
        playingPositionRef.current = { time: el.currentTime, since: performance.now() };
        return;
      }
      if (el.currentTime - last.time > 0.05) clearStallTimer();
      if (performance.now() - last.since >= 1000 && el.currentTime - last.time > 0.5) {
        failoverAttemptsRef.current = 0;
        urlRefreshTriedRef.current = false;
        playingPositionRef.current = { time: el.currentTime, since: performance.now() };
      }
    };

    const onStallSignal = (mode: TransportMode) => {
      if (mode !== activeModeRef.current) return;
      if (!playIntentRef.current || handingOffRef.current || bootVisibleRef.current) return;
      const el = mode === 'dsp' ? dsp : direct;
      if (!el || el.paused || el.ended) return;
      if (stallTimerRef.current !== null) return;

      const snapshotTime = el.currentTime;
      const epoch = transportEpochRef.current;
      playingPositionRef.current = null;
      const waitMs = el.seeking ? SEEK_STALL_FAILOVER_MS : STALL_FAILOVER_MS;
      stallTimerRef.current = window.setTimeout(() => {
        stallTimerRef.current = null;
        if (epoch !== transportEpochRef.current || mode !== activeModeRef.current ||
            !playIntentRef.current || handingOffRef.current) {
          return;
        }
        const currentEl = mode === 'dsp' ? dspAudioRef.current : audioRef.current;
        if (!currentEl || currentEl.paused || currentEl.ended) {
          return;
        }
        if (isMediaStalled(currentEl, snapshotTime)) recoverAudio(mode);
      }, waitMs);
    };

    const bind = (el: HTMLAudioElement | null, mode: TransportMode) => {
      if (!el) return () => {};
      const handleStall = () => onStallSignal(mode);
      const handleFlow = () => onProgress(mode);
      el.addEventListener('stalled', handleStall);
      el.addEventListener('waiting', handleStall);
      el.addEventListener('seeking', handleStall);
      el.addEventListener('timeupdate', handleFlow);

      return () => {
        el.removeEventListener('stalled', handleStall);
        el.removeEventListener('waiting', handleStall);
        el.removeEventListener('seeking', handleStall);
        el.removeEventListener('timeupdate', handleFlow);

      };
    };

    const unbindDirect = bind(direct, 'direct');
    const unbindDsp = bind(dsp, 'dsp');

    return () => {
      clearStallTimer();
      unbindDirect();
      unbindDsp();
    };
  }, [audioSource, bootVisibleRef, recoverAudio, dspElementRevision]);

  return {
    getActiveAudio,
    audioRef,
    dspAudioRef,
    dspElementRevision,
    audioSource,
    dspAudioSource,
    activeEdge,
    needsGesture,
    setNeedsGesture,
    audioError,
    isAudioReady,
    isPlaying,
    syncSnapshot,
    audioBlocked,
    startPlayback,
    pausePlayback,
    reloadStream,
    prepareForChannelSwitch,
    onBroadcastSynced,
    togglePlay,
    handleResyncLive,
    forceResync,
    prepareAudio,
    rollbackBootAudio,
    handleAudioLoadedMetadata,
    handleAudioPlay,
    handleAudioPause,
    handleAudioError,
    handleAudioEnded,
  };
}

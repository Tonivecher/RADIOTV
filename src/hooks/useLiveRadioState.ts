import { useCallback, useEffect, useRef, useState } from 'react';
import { LiveClock } from '../audio/liveSync';
import { EMPTY_STATE } from '../constants/radio';
import { UI_STRINGS, getCurrentLocale } from '../i18n/translations';
import { ChatMessageItem, RadioStatePayload, WaveformMoment } from '../types/radio';
import type { PresenceSnapshot } from '../river/scene';
import {
  applyMessageToRadioState,
  applyMomentToRadioState,
  mergeRadioStateSnapshot,
  parseRadioStateResponse,
} from '../utils/radioState';

interface UseLiveRadioStateParams {
  onBroadcastSynced: (setKey: string) => void;
}

export function useLiveRadioState({ onBroadcastSynced }: UseLiveRadioStateParams) {
  const [channelId, setChannelId] = useState<string>('ch-main');
  const [radioState, setRadioState] = useState<RadioStatePayload>(EMPTY_STATE);
  const [stateError, setStateError] = useState('');
  const [isStateLoaded, setIsStateLoaded] = useState<boolean>(false);
  const [livePositionSec, setLivePositionSec] = useState<number>(0);

  const [liveClock] = useState(() => new LiveClock());

  const channelIdRef = useRef<string>('ch-main');
  const anchorChannelRef = useRef<string>('');
  const currentSetIdRef = useRef<string>('');
  const stateRequestRef = useRef(0);
  const stateAbortRef = useRef<AbortController | null>(null);
  const fetchInFlightRef = useRef<boolean>(false);
  const stateLoadRef = useRef<{ channel: string; promise: Promise<void> } | null>(null);
  const loadedStateChannelRef = useRef<string>('');
  const lastRolloverFetchRef = useRef<number>(0);
  const durationRef = useRef<number>(EMPTY_STATE.broadcast.durationSec);
  const presenceRef = useRef<PresenceSnapshot>({
    channelKey: 'ch-main',
    heatmap: [],
    durationSec: 0,
    positionSec: 0,
    impulseSeq: 0,
    impulseKind: 'moment',
    impulseWeight: 0,
  });

  const getPresence = useCallback(() => presenceRef.current, []);

  const onBroadcastSyncedRef = useRef(onBroadcastSynced);
  onBroadcastSyncedRef.current = onBroadcastSynced;

  const applyMoment = useCallback((data: { moment: WaveformMoment; heatmap?: number[] }) => {
    if (
      Array.isArray(data.heatmap) &&
      (!currentSetIdRef.current || String(data.moment?.setId) === currentSetIdRef.current)
    ) {
      presenceRef.current.heatmap = data.heatmap;
    }
    setRadioState((prev) => applyMomentToRadioState(prev, data));
  }, []);

  const applyMessage = useCallback((message: ChatMessageItem) => {
    setRadioState((prev) => applyMessageToRadioState(prev, message));
  }, []);

  const fetchRadioState = useCallback(
    (targetChannel: string): Promise<void> => {
      if (targetChannel !== channelIdRef.current) {
        return Promise.resolve();
      }
      if (stateLoadRef.current?.channel === targetChannel) {
        return stateLoadRef.current.promise;
      }

      const requestId = ++stateRequestRef.current;
      stateAbortRef.current?.abort();
      const operation = new AbortController();
      stateAbortRef.current = operation;
      fetchInFlightRef.current = true;
      const attempts = loadedStateChannelRef.current === targetChannel ? 1 : 3;

      const run = async () => {
        for (let attempt = 0; attempt < attempts; attempt += 1) {
          if (operation.signal.aborted) {
            return;
          }
          const controller = new AbortController();
          const cancel = () => controller.abort();
          operation.signal.addEventListener('abort', cancel, { once: true });
          const errCopy = UI_STRINGS[getCurrentLocale()].errors;
          let timedOut = false;
          let retryable = true;
          let failureMessage: string = errCopy.stateUnreachable;
          const timeout = window.setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, attempts > 1 ? [6500, 9000, 15000][attempt] : 15000);

          try {
            const requestedAt = Date.now();
            const res = await fetch(
              `/api/radio/state?channel=${encodeURIComponent(targetChannel)}`,
              { signal: controller.signal }
            );
            if (!res.ok) {
              retryable = res.status >= 500 || res.status === 408 || res.status === 429;
              failureMessage = errCopy.stateHttp(res.status);
              throw new Error(failureMessage);
            }

            const raw: unknown = await res.json().catch((error: unknown) => {
              if (error instanceof SyntaxError) {
                retryable = false;
                failureMessage = errCopy.invalidPayload;
              }
              throw error;
            });

            retryable = false;
            failureMessage = errCopy.invalidPayload;
            const receivedAt = Date.now();

            // User switched channel while this request was in flight: drop the stale answer.
            if (targetChannel !== channelIdRef.current || requestId !== stateRequestRef.current) {
              return;
            }

            const parsed = parseRadioStateResponse(raw, targetChannel, receivedAt);

            // Assume a symmetric network path: the server stamped its time half a round-trip ago.
            liveClock.observeOffset(parsed.serverNow - (requestedAt + receivedAt) / 2);

            setRadioState((prev) =>
              mergeRadioStateSnapshot(prev, parsed.state, parsed.socialRevision)
            );

            // Anchor the live clock; the key restarts the sub-second estimate when the set changes.
            const setKey = String(parsed.state.broadcast.setId);
            const durationSec = parsed.state.broadcast.durationSec;
            const positionSec = parsed.state.broadcast.positionSec;

            liveClock.observe(`${targetChannel}:${setKey}`, Number(positionSec), parsed.serverNow);
            anchorChannelRef.current = targetChannel;
            currentSetIdRef.current = setKey;
            durationRef.current = durationSec;
            const livePos = liveClock.getTargetSec();
            presenceRef.current = {
              ...presenceRef.current,
              channelKey: `${targetChannel}:${setKey}`,
              heatmap: parsed.state.heatmap,
              durationSec,
              positionSec: livePos,
            };
            setLivePositionSec(livePos);
            loadedStateChannelRef.current = targetChannel;
            setIsStateLoaded(true);
            setStateError('');

            onBroadcastSyncedRef.current(setKey);
            return;
          } catch (error) {
            if (
              operation.signal.aborted ||
              targetChannel !== channelIdRef.current ||
              requestId !== stateRequestRef.current
            ) {
              return;
            }
            if (!retryable && error instanceof Error && error.message) {
              failureMessage = error.message;
            }
            if (!(timedOut || retryable) || attempt === attempts - 1) {
              // A temporary refresh failure must not unload a valid, playing stream.
              if (loadedStateChannelRef.current !== targetChannel) {
                setIsStateLoaded(false);
              }
              setStateError(
                timedOut ? UI_STRINGS[getCurrentLocale()].errors.stateTimeout : failureMessage
              );
              return;
            }
          } finally {
            window.clearTimeout(timeout);
            operation.signal.removeEventListener('abort', cancel);
          }

          // Backoff belongs to this load and is cancelled on channel switch or unmount.
          await new Promise<void>((resolve) => {
            const finish = () => {
              window.clearTimeout(timer);
              operation.signal.removeEventListener('abort', finish);
              resolve();
            };
            const timer = window.setTimeout(finish, attempt === 0 ? 650 : 1500);
            operation.signal.addEventListener('abort', finish, { once: true });
            if (operation.signal.aborted) {
              finish();
            }
          });
        }
      };

      const promise = run().finally(() => {
        if (requestId !== stateRequestRef.current) {
          return;
        }
        fetchInFlightRef.current = false;
        stateLoadRef.current = null;
        stateAbortRef.current = null;
      });
      stateLoadRef.current = { channel: targetChannel, promise };
      return promise;
    },
    [liveClock]
  );

  const switchChannelState = useCallback((next: string) => {
    if (channelIdRef.current === next) return;
    channelIdRef.current = next;
    ++stateRequestRef.current;
    stateAbortRef.current?.abort();
    stateAbortRef.current = null;
    stateLoadRef.current = null;
    fetchInFlightRef.current = false;
    anchorChannelRef.current = '';
    currentSetIdRef.current = '';
    durationRef.current = 0;
    lastRolloverFetchRef.current = 0;
    presenceRef.current = {
      channelKey: next,
      heatmap: [],
      durationSec: 0,
      positionSec: 0,
      impulseSeq: presenceRef.current.impulseSeq,
      impulseKind: 'moment',
      impulseWeight: 0,
    };
    liveClock.reset();
    loadedStateChannelRef.current = '';
    setIsStateLoaded(false);
    setStateError('');
    setLivePositionSec(0);
    setChannelId(next);
  }, [liveClock]);

  useEffect(() => {
    void fetchRadioState(channelId);
    return () => {
      ++stateRequestRef.current;
      stateAbortRef.current?.abort();
      stateAbortRef.current = null;
      stateLoadRef.current = null;
      fetchInFlightRef.current = false;
    };
  }, [channelId, fetchRadioState]);

  useEffect(() => {
    const recoverInitialState = () => {
      if (!document.hidden && loadedStateChannelRef.current !== channelIdRef.current) {
        void fetchRadioState(channelIdRef.current);
      }
    };
    window.addEventListener('online', recoverInitialState);
    document.addEventListener('visibilitychange', recoverInitialState);
    return () => {
      window.removeEventListener('online', recoverInitialState);
      document.removeEventListener('visibilitychange', recoverInitialState);
    };
  }, [fetchRadioState]);

  // Connect to Real-Time SSE stream (/api/radio/events)
  useEffect(() => {
    let es: EventSource | null = null;
    let stopped = false;
    let attempts = 0;
    let timer: number | undefined;
    let reconnecting = false;
    const scheduleReconnect = () => {
      if (stopped || timer !== undefined) return;
      reconnecting = true;
      const delay = Math.min(30000, 1000 * 2 ** attempts) + Math.random() * 400;
      attempts = Math.min(attempts + 1, 5);
      timer = window.setTimeout(connect, delay);
    };
    function connect() {
      timer = undefined;
      if (stopped || channelIdRef.current !== channelId) return;
      let source: EventSource;
      try {
        source = new EventSource(`/api/radio/events?channel=${encodeURIComponent(channelId)}`);
      } catch {
        scheduleReconnect();
        return;
      }
      es = source;
      let receivedConnected = false;
      const current = () => !stopped && es === source && channelIdRef.current === channelId;
      source.onerror = () => {
        if (!current()) return;
        source.close();
        es = null;
        scheduleReconnect();
      };

      source.addEventListener('connected', () => {
        if (!current()) return;
        attempts = 0;
        if (reconnecting || receivedConnected) void fetchRadioState(channelId);
        receivedConnected = true;
        reconnecting = false;
      });
      for (const event of ['moment:created', 'moment:liked']) {
        source.addEventListener(event, (ev: MessageEvent) => {
          if (!current()) return;
          try {
            applyMoment(JSON.parse(ev.data));
            const p = presenceRef.current;
            p.impulseSeq += 1;
            p.impulseKind = event === 'moment:created' ? 'moment' : 'like';
            p.impulseWeight = event === 'moment:created' ? 1.0 : 0.7;
          } catch {
            // malformed event
          }
        });
      }
      for (const event of ['chat:message', 'chat:reaction']) {
        source.addEventListener(event, (ev: MessageEvent) => {
          if (!current()) return;
          try {
            applyMessage(JSON.parse(ev.data).message);
            if (event === 'chat:reaction') {
              const p = presenceRef.current;
              p.impulseSeq += 1;
              p.impulseKind = 'reaction';
              p.impulseWeight = 0.6;
            }
          } catch {
            // malformed event
          }
        });
      }
      source.addEventListener('listeners:update', (ev: MessageEvent) => {
        if (!current()) return;
        try {
          const data = JSON.parse(ev.data);
          if (data.channelId === channelId && typeof data.listenersCount === 'number') {
            setRadioState((prev) => ({ ...prev, listenersCount: data.listenersCount }));
          }
        } catch {
          // malformed event
        }
      });

      // Server heartbeat (every 8 s): authoritative on-air position for every channel.
      source.addEventListener('broadcast:tick', (ev: MessageEvent) => {
        if (!current()) return;
        try {
          const data = JSON.parse(ev.data);
          const mine = Array.isArray(data.channels)
            ? data.channels.find((c: { id?: string }) => c.id === channelId)
            : null;
          if (!mine) {
            return;
          }

          const serverMs = Number(data.serverTime);
          if (Number.isFinite(serverMs)) {
            // One-way latency only ever shrinks this sample; LiveClock keeps the best (largest) recent one.
            liveClock.observeOffset(serverMs - Date.now());
          }
          const setKey = String(mine.setId);
          if (anchorChannelRef.current !== channelId || setKey !== currentSetIdRef.current) {
            if (!fetchInFlightRef.current) void fetchRadioState(channelId);
            return;
          }
          if (Number.isFinite(serverMs)) {
            liveClock.observe(`${channelId}:${setKey}`, Number(mine.positionSec), serverMs);
          }
          if (typeof mine.listenersCount === 'number') {
            setRadioState((prev) =>
              prev.listenersCount === mine.listenersCount
                ? prev
                : { ...prev, listenersCount: mine.listenersCount }
            );
          }
        } catch {
          // ignore malformed tick
        }
      });
    }
    const onOnline = () => {
      if (es || stopped) return;
      window.clearTimeout(timer);
      connect();
    };
    connect();
    window.addEventListener('online', onOnline);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      es?.close();
      window.removeEventListener('online', onOnline);
    };
  }, [channelId, fetchRadioState, liveClock, applyMoment, applyMessage]);

  // Live clock → React state once a second. The position is derived from the server clock (not
  // incremented), so it stays correct even when the browser throttles timers in a background tab.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!liveClock.hasEstimate()) {
        return;
      }
      const dur = durationRef.current;
      if (!(dur > 0)) {
        return;
      }
      const pos = liveClock.getTargetSec();
      if (pos >= dur) {
        const now = Date.now();
        if (!fetchInFlightRef.current && now - lastRolloverFetchRef.current > 1500) {
          lastRolloverFetchRef.current = now;
          void fetchRadioState(channelIdRef.current);
        }
        presenceRef.current.positionSec = dur;
        setLivePositionSec(dur);
        return;
      }
      presenceRef.current.positionSec = pos;
      setLivePositionSec(pos);
    }, 1000);

    return () => window.clearInterval(timer);
  }, [fetchRadioState, liveClock]);

  useEffect(() => {
    if (!isStateLoaded || radioState.peaks.length > 0) {
      return;
    }
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void fetchRadioState(channelId);
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [isStateLoaded, radioState.peaks.length, channelId, fetchRadioState]);

  return {
    channelId,
    channelIdRef,
    radioState,
    stateError,
    isStateLoaded,
    livePositionSec,
    liveClock,
    anchorChannelRef,
    currentSetIdRef,
    durationRef,
    fetchInFlightRef,
    loadedStateChannelRef,
    fetchRadioState,
    switchChannelState,
    applyMoment,
    applyMessage,
    getPresence,
  };
}

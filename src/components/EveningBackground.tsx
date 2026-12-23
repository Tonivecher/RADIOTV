import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { getReactiveAudioEnergy } from '../audio/reactiveTelemetry';
import { resolveChannelAsciiProfile } from '../constants/ascii';
import { useI18n } from '../i18n/I18nContext';
import { AsciiDotsRenderer } from '../utils/asciiDotsRenderer';
import { bindBallLightningInteraction } from '../utils/asciiGlobe';
import { safeStorage } from '../utils/storage';
import { StudioMotionScope, useSpatialMotion } from './SpatialMotion';

export interface BackgroundHandle {
  prepare: () => void;
}

export interface BackgroundMediaInfo {
  sourceUrl: string;
  posterUrl: string;
}

interface EveningBackgroundProps {
  channelId: string;
  portalActive?: boolean;
  suspended?: boolean;
  onReady: () => void;
  onError: (message: string) => void;
  onNeedsGesture: () => void;
  onMediaChange?: (media: BackgroundMediaInfo) => void;
  retry: number;
  showControls: boolean;
  controlsHost: HTMLElement | null;
}

const TARGET_FPS_MS = 1000 / 32;

/** Render the native video stream through the live ASCII-dots pipeline. */
export const EveningBackground = forwardRef<BackgroundHandle, EveningBackgroundProps>(
  function EveningBackground(props, ref) {
    return (
      <StudioMotionScope>
        <EveningBackgroundInner ref={ref} {...props} />
      </StudioMotionScope>
    );
  }
);

const EveningBackgroundInner = forwardRef<BackgroundHandle, EveningBackgroundProps>(
  function EveningBackgroundInner(
    {
      channelId,
      portalActive = false,
      suspended = false,
      onReady,
      onError,
      onNeedsGesture,
      onMediaChange,
      retry,
      showControls,
      controlsHost,
    },
    ref
  ) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const posterImgRef = useRef<HTMLImageElement | null>(null);
    const rendererRef = useRef<AsciiDotsRenderer | null>(null);
    const stageSizeRef = useRef({ width: 0, height: 0 });

    const callbacks = useRef({ onReady, onError, onNeedsGesture, onMediaChange });
    callbacks.current = { onReady, onError, onNeedsGesture, onMediaChange };

    const { t } = useI18n();
    const { x: pointerX, y: pointerY, backgroundX, backgroundY, visible, setBackgroundPaused, reducedMotion } =
      useSpatialMotion();
    const [source] = useState(() =>
      window.matchMedia('(max-width: 760px)').matches
        ? '/media/evening-mobile.mp4'
        : '/media/evening-desktop.mp4'
    );
    const [requestedSource, setRequestedSource] = useState('');
    const [paused, setPaused] = useState(
      () => safeStorage.getItem('radiotv_video_paused') === '1'
    );
    const [localRetry, setLocalRetry] = useState(0);
    const [error, setError] = useState('');
    const [preparing, setPreparing] = useState(false);
    const [videoReady, setVideoReady] = useState(false);
    const [posterLoadedTick, setPosterLoadedTick] = useState(0);
    const [posterFailed, setPosterFailed] = useState(false);

    const retryQuery = retry || localRetry ? `?retry=${retry}-${localRetry}` : '';
    const posterUrl = `/media/evening-poster.jpg${retryQuery}`;
    const sourceUrl = source + retryQuery;
    const videoSource = requestedSource === sourceUrl ? requestedSource : undefined;

    const ready = () => {
      setPreparing(false);
      setError('');
      callbacks.current.onReady();
    };

    const fail = (message: string) => {
      setPreparing(false);
      setVideoReady(false);
      setError(message);
      callbacks.current.onError(message);
    };

    useEffect(() => {
      setBackgroundPaused(paused);
    }, [paused, setBackgroundPaused]);

    useEffect(() => {
      callbacks.current.onMediaChange?.({
        sourceUrl,
        posterUrl,
      });
    }, [sourceUrl, posterUrl]);

    const prepare = (resume = false) => {
      const video = videoRef.current;
      if (!document.hidden && (!paused || resume) && !reducedMotion && !suspended && video?.getAttribute('src')) {
        void video.play().catch(error => {
          if (error?.name === 'NotAllowedError' && video.isConnected && !document.hidden) {
            callbacks.current.onNeedsGesture();
          }
        });
      }
    };

    useImperativeHandle(ref, () => ({ prepare }));

    // Keep poster image decoded so ASCII rendering has an immediate fallback on pause / reduced motion.
    useEffect(() => {
      let active = true;
      const img = new Image();
      setPosterFailed(false);
      img.decoding = 'async';
      const failed = () => { if (active) setPosterFailed(true); };
      const timeout = window.setTimeout(failed, 25000);
      img.onload = () => {
        window.clearTimeout(timeout);
        if (!active) return;
        posterImgRef.current = img;
        setPosterFailed(false);
        setPosterLoadedTick((t) => t + 1);
      };
      img.onerror = () => {
        window.clearTimeout(timeout);
        failed();
      };
      img.src = posterUrl;
      return () => {
        active = false;
        window.clearTimeout(timeout);
        img.onload = img.onerror = null;
        if (posterImgRef.current === img) posterImgRef.current = null;
      };
    }, [posterUrl]);

    useEffect(() => {
      setVideoReady(false);
      setError('');
    }, [sourceUrl, reducedMotion]);

    useEffect(() => {
      if (!reducedMotion && !paused && !suspended) setRequestedSource(sourceUrl);
    }, [sourceUrl, reducedMotion, paused, suspended]);

    useEffect(() => {
      const unbindGlobe = bindBallLightningInteraction();
      return () => {
        unbindGlobe();
        rendererRef.current?.dispose();
        rendererRef.current = null;
      };
    }, []);

    useEffect(() => {
      const video = videoRef.current;
      if (!video || !videoSource || paused || suspended || reducedMotion) {
        video?.pause();
        return;
      }

      let hasFrame = false;
      setPreparing(true);
      const loaded = () => {
        if (hasFrame || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) return;
        hasFrame = true;
        window.clearTimeout(timeout);
        window.clearTimeout(posterGrace);
        setVideoReady(true);
        ready();
      };
      const unavailable = () => {
        hasFrame = true;
        window.clearTimeout(timeout);
        window.clearTimeout(posterGrace);
        fail(t.background.videoFailed);
      };
      const syncVisibility = () => {
        if (document.hidden) video.pause();
        else prepare();
      };
      const posterGrace = window.setTimeout(() => {
        if (!hasFrame && posterImgRef.current) ready();
      }, 2000);
      const timeout = window.setTimeout(() => {
        if (!hasFrame) {
          if (posterImgRef.current) ready();
          else fail(t.background.videoSlow);
        }
      }, 25000);
      video.addEventListener('loadeddata', loaded);
      video.addEventListener('canplay', loaded);
      video.addEventListener('error', unavailable);
      document.addEventListener('visibilitychange', syncVisibility);

      if (video.error) unavailable();
      else loaded();
      syncVisibility();

      return () => {
        window.clearTimeout(posterGrace);
        window.clearTimeout(timeout);
        video.removeEventListener('loadeddata', loaded);
        video.removeEventListener('canplay', loaded);
        video.removeEventListener('error', unavailable);
        document.removeEventListener('visibilitychange', syncVisibility);
        video.pause();
      };
    }, [videoSource, reducedMotion, paused, suspended, t.background.videoFailed, t.background.videoSlow]);

    useEffect(() => {
      if (!paused && !reducedMotion) return;
      if (posterImgRef.current) ready();
      else if (posterFailed) fail(t.background.bgFailed);
    }, [paused, reducedMotion, posterLoadedTick, posterFailed, t.background.bgFailed]);

    // Track ambient container size and render live / static ASCII-dots frames.
    useEffect(() => {
      const stage = stageRef.current;
      const canvas = canvasRef.current;
      if (!stage || !canvas || suspended) return;

      if (!rendererRef.current) {
        rendererRef.current = new AsciiDotsRenderer();
      }
      const renderer = rendererRef.current;
      const profile = resolveChannelAsciiProfile(channelId);

      const measure = () => {
        const rect = stage.getBoundingClientRect();
        stageSizeRef.current = {
          width: Math.max(1, Math.round(rect.width || window.innerWidth)),
          height: Math.max(1, Math.round(rect.height || window.innerHeight)),
        };
      };
      measure();

      const drawOnce = (nowMs: number, animate: boolean) => {
        const { width, height } = stageSizeRef.current;
        const video = videoRef.current;
        const hasVideoFrame =
          !reducedMotion &&
          video &&
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          video.videoWidth > 0;
        const mediaSource = hasVideoFrame ? video : posterImgRef.current;
        const timeSec = nowMs * 0.001;
        const energy = getReactiveAudioEnergy(timeSec);
        const normX = window.innerWidth > 0 ? Math.max(0, Math.min(1, pointerX.get() / window.innerWidth)) : 0.5;
        const normY = window.innerHeight > 0 ? Math.max(0, Math.min(1, pointerY.get() / window.innerHeight)) : 0.5;

        renderer.renderFrame(canvas, mediaSource, {
          width,
          height,
          dpr: 1,
          overscanTopPx: 44,
          timeSec,
          profile,
          animate,
          audioLevel: energy.level,
          pointerX: normX,
          pointerY: normY,
        });
      };

      const observer = new ResizeObserver(() => {
        measure();
        if (!document.hidden) drawOnce(performance.now(), !paused && !reducedMotion && visible);
      });
      observer.observe(stage);

      const shouldStream = !paused && !reducedMotion && visible && !portalActive;
      if (!document.hidden) drawOnce(performance.now(), shouldStream);

      if (!shouldStream) {
        return () => {
          observer.disconnect();
        };
      }

      let rafId = 0;
      let lastDrawAt = 0;
      const tick = (nowMs: number) => {
        if (document.hidden) {
          rafId = 0;
          return;
        }
        if (nowMs - lastDrawAt >= TARGET_FPS_MS) {
          lastDrawAt = nowMs;
          drawOnce(nowMs, true);
        }
        rafId = window.requestAnimationFrame(tick);
      };
      const syncVisibility = () => {
        window.cancelAnimationFrame(rafId);
        rafId = document.hidden ? 0 : window.requestAnimationFrame(tick);
      };
      syncVisibility();
      document.addEventListener('visibilitychange', syncVisibility);

      return () => {
        observer.disconnect();
        window.cancelAnimationFrame(rafId);
        document.removeEventListener('visibilitychange', syncVisibility);
      };
    }, [channelId, paused, reducedMotion, visible, portalActive, suspended, videoSource, videoReady, posterLoadedTick, pointerX, pointerY]);

    const toggleVideo = () => {
      const next = !paused;
      safeStorage.setItem('radiotv_video_paused', next ? '1' : '0');
      if (next) {
        videoRef.current?.pause();
      } else {
        prepare(true);
      }
      setPaused(next);
    };

    const backgroundPaused = paused || !visible || Boolean(reducedMotion);
    const showAurora = paused || Boolean(error) || Boolean(reducedMotion) || !videoReady;

    return (
      <>
        <div className="evening-background" aria-hidden="true">
          <motion.div
            className="evening-background__pointer"
            style={{ x: backgroundX, y: backgroundY }}
          >
            <div
              className="evening-background__scroll"
              data-paused={backgroundPaused ? 'true' : undefined}
            >
              <div
                ref={stageRef}
                className="evening-background__ambient"
                data-paused={backgroundPaused ? 'true' : undefined}
              >
                {!reducedMotion && (
                  <video
                    ref={videoRef}
                    className="evening-background__source"
                    src={videoSource}
                    muted
                    loop
                    playsInline
                    preload="auto"
                  />
                )}
                <canvas ref={canvasRef} className="evening-background__canvas" />
              </div>
            </div>
          </motion.div>
          <div
            className="evening-aurora"
            data-active={showAurora ? 'true' : 'false'}
            data-paused={!visible ? 'true' : undefined}
            data-static={reducedMotion ? 'true' : undefined}
          >
            <div className="evening-aurora__layer" />
          </div>
          <div className="evening-background__shade" />
        </div>

        {showControls &&
          controlsHost &&
          createPortal(
            <div className="background-controls">
              <button
                type="button"
                className="background-toggle"
                aria-pressed={paused || Boolean(reducedMotion)}
                aria-label={
                  error
                    ? t.background.retryVideo
                    : reducedMotion
                      ? t.background.staticBg
                      : paused
                        ? t.background.playVideo
                        : preparing
                          ? t.background.loadingVideo
                          : t.background.pauseVideo
                }
                title={
                  error ||
                  (reducedMotion
                    ? t.background.staticBg
                    : paused
                      ? t.background.playVideo
                      : t.background.pauseVideo)
                }
                onClick={
                  error
                    ? () => {
                        setError('');
                        setLocalRetry((v) => v + 1);
                      }
                    : toggleVideo
                }
                disabled={Boolean(reducedMotion) && !error}
                aria-busy={preparing}
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="4" width="18" height="16" rx="5" />
                  {error ? (
                    <path d="M12 8v5m0 3h.01" />
                  ) : paused || reducedMotion ? (
                    <path d="m10 8 5 4-5 4Z" />
                  ) : (
                    <path d="M10 8v8m4-8v8" />
                  )}
                </svg>
                <span>{error ? t.background.btnRetry : t.background.btnBg}</span>
              </button>
              {error && (
                <span className="visually-hidden" role="alert">
                  {error}
                </span>
              )}
            </div>,
            controlsHost
          )}
      </>
    );
  }
);

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

export interface AtollScrollContextValue {
  lenisRef: React.RefObject<Lenis | null>;
  miniDockVisible: boolean;
  scrollToTop: () => void;
}

const AtollScrollContext = createContext<AtollScrollContextValue>({
  lenisRef: { current: null },
  miniDockVisible: false,
  scrollToTop: () => window.scrollTo({ top: 0, behavior: 'smooth' }),
});

export function useAtollScrollContext(): AtollScrollContextValue {
  return useContext(AtollScrollContext);
}

interface UseAtollScrollOptions {
  active: boolean;
  locked: boolean;
  bootComplete: boolean;
  reducedMotion: boolean;
}

/**
 * Atoll Digital Lenis + GSAP Ticker + ScrollTrigger + Smart Bottom-Bar + 3D Stack & Line Choreography
 * Mirrors `initSmoothScroll`, `initBottomBarLenis`, `init3DStackCards`, and `initSlidingServices` from `main.js`.
 */
export function useAtollScroll({
  active,
  locked,
  bootComplete,
  reducedMotion,
}: UseAtollScrollOptions): AtollScrollContextValue {
  const lenisRef = useRef<Lenis | null>(null);
  const [miniDockVisible, setMiniDockVisible] = useState(false);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  // 1. Lenis + GSAP Ticker + Smart Bottom Dock (`initBottomBarLenis` lines 2067-2088)
  useEffect(() => {
    if (!active) {
      setMiniDockVisible(false);
      return;
    }
    if (reducedMotion) {
      lenisRef.current = null;
      let lastY = window.scrollY;
      const onNativeScroll = () => {
        const y = window.scrollY;
        const dir = y > lastY ? 1 : y < lastY ? -1 : 0;
        lastY = y;
        if (lockedRef.current || document.hidden) return;
        const thr = Math.max(420, window.innerHeight * 0.78);
        if (y <= thr) {
          setMiniDockVisible(false);
        } else if (dir === -1) {
          setMiniDockVisible(true);
        } else if (dir === 1) {
          setMiniDockVisible(false);
        }
      };
      window.addEventListener('scroll', onNativeScroll, { passive: true });
      return () => {
        window.removeEventListener('scroll', onNativeScroll);
      };
    }

    const lenis = new Lenis({
      autoRaf: false,
      lerp: 0.105,
      smoothWheel: true,
      syncTouch: false,
      anchors: { offset: -110 },
      prevent: (node) =>
        Boolean(node.closest('.chat-stream, .auth-modal, .moscow-intro, [data-lenis-prevent]')),
    });
    lenisRef.current = lenis;

    lenis.on('scroll', ScrollTrigger.update);

    let dockFrame = 0;
    let vis = false;
    const minVel = 0.05;
    const getThreshold = () => Math.max(420, window.innerHeight * 0.78);

    const onLenisScroll = ({
      scroll: y,
      direction: dir,
      velocity: v,
    }: {
      scroll: number;
      direction: number;
      velocity: number;
    }) => {
      if (dockFrame || lockedRef.current || document.hidden) return;
      dockFrame = window.requestAnimationFrame(() => {
        dockFrame = 0;
        if (lockedRef.current || document.hidden) return;
        const past = y > getThreshold();
        if (!past) {
          if (vis) {
            vis = false;
            setMiniDockVisible(false);
          }
        } else if (dir === -1 && Math.abs(v) > minVel) {
          if (!vis) {
            vis = true;
            setMiniDockVisible(true);
          }
        } else if (dir === 1 && Math.abs(v) > minVel) {
          if (vis) {
            vis = false;
            setMiniDockVisible(false);
          }
        }
      });
    };

    lenis.on('scroll', onLenisScroll);

    return () => {
      window.cancelAnimationFrame(dockFrame);
      try {
        lenis.off('scroll', ScrollTrigger.update);
        lenis.off('scroll', onLenisScroll);
      } catch {
        // ignore cleanup race
      }
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [active, reducedMotion]);

  // 2. Sync Lenis stop/start with BootPreloader & Auth Modal
  useEffect(() => {
    const lenis = lenisRef.current;
    if (!lenis) return;
    let refreshFrame = 0;
    const tick = () => lenis.raf(performance.now());
    const stop = () => {
      gsap.ticker.remove(tick);
      window.cancelAnimationFrame(refreshFrame);
      if (lenisRef.current === lenis) lenis.stop();
    };
    const sync = () => {
      if (locked || document.hidden) {
        stop();
        return;
      }
      lenis.start();
      gsap.ticker.add(tick);
      refreshFrame = window.requestAnimationFrame(() => ScrollTrigger.refresh());
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      stop();
    };
  }, [active, locked, reducedMotion]);

  // 3. Global Atoll Scroll Choreography: Architectural Lines, 3D Stack Folding & Slide-In Cards
  useEffect(() => {
    if (!bootComplete || reducedMotion) {
      return;
    }

    let resizeTimer = 0;
    const mm = gsap.matchMedia();
    const ctx = gsap.context(() => {
      // Hero initial cascade lines (`homeFirstAnim`)
      const heroHorizLines = gsap.utils.toArray<HTMLElement>('[data-hero-first-line]');
      if (heroHorizLines.length > 0) {
        gsap.fromTo(
          heroHorizLines,
          { scaleX: 0, transformOrigin: 'left center' },
          {
            scaleX: 1,
            duration: 1.3,
            stagger: 0.14,
            ease: 'power4.inOut',
            overwrite: 'auto',
          }
        );
      }

      const heroVertLines = gsap.utils.toArray<HTMLElement>('[data-hero-vertical-line]');
      if (heroVertLines.length > 0) {
        gsap.fromTo(
          heroVertLines,
          { scaleY: 0, transformOrigin: 'top center' },
          {
            scaleY: 1,
            duration: 1.3,
            stagger: 0.12,
            ease: 'power4.inOut',
            overwrite: 'auto',
          }
        );
      }

      // Scroll-triggered horizontal architectural lines (`[data-line-width-anim]`)
      gsap.utils.toArray<HTMLElement>('[data-line-width-anim]').forEach((lineEl) => {
        gsap.fromTo(
          lineEl,
          { width: '0%' },
          {
            width: '100%',
            duration: 1.3,
            ease: 'power4.inOut',
            scrollTrigger: {
              trigger: lineEl,
              start: 'top 92%',
              once: true,
            },
          }
        );
      });

      // Scroll-triggered vertical architectural lines (`[data-about-vertical-line]`)
      gsap.utils.toArray<HTMLElement>('[data-about-vertical-line]').forEach((vLine) => {
        gsap.fromTo(
          vLine,
          { height: '0%' },
          {
            height: '100%',
            duration: 1.3,
            ease: 'power4.inOut',
            scrollTrigger: {
              trigger: vLine,
              start: 'top 90%',
              once: true,
            },
          }
        );
      });

      // Desktop >= 1024px: Sticky Section Folding + 3D Stack + Slide-In Service Cards
      mm.add('(min-width: 1024px)', () => {
        const stackWrapper = document.querySelector<HTMLElement>('.stack_cards_wrapper');
        if (stackWrapper) {
          gsap.set(stackWrapper, { perspective: 1000 });
        }

        const etherTrack = document.querySelector<HTMLElement>('.ether-stack-track');
        const etherCard = document.getElementById('ether-stage');
        const foldableUpper = etherCard?.querySelector<HTMLElement>('.hero-foldable-upper');

        if (etherTrack && etherCard) {
          gsap.set(etherCard, {
            transformOrigin: 'top center',
            transformStyle: 'preserve-3d',
          });

          const etherTl = gsap.timeline({
            scrollTrigger: {
              trigger: etherTrack,
              scrub: true,
              // Begin strictly after scrollY > 48px so top-of-page sky-gap geometry is untouched at scrollY=0
              start: 'top top-=48',
              end: 'bottom top+=280',
              invalidateOnRefresh: true,
            },
          });

          if (foldableUpper) {
            etherTl.to(
              foldableUpper,
              {
                autoAlpha: 0.08,
                y: -36,
                scale: 0.96,
                ease: 'none',
              },
              0
            );
          }

          etherTl.to(
            etherCard,
            {
              rotateX: -10,
              z: -50,
              ease: 'none',
            },
            0
          );
        }

        const dspTrack = document.querySelector<HTMLElement>('.dsp-stack-track');
        const dspCard = document.getElementById('dsp-stage');
        if (dspTrack && dspCard) {
          gsap.set(dspCard, {
            transformOrigin: 'top center',
            transformStyle: 'preserve-3d',
          });

          gsap
            .timeline({
              scrollTrigger: {
                trigger: dspTrack,
                scrub: true,
                start: 'bottom bottom-=60',
                end: 'bottom top+=220',
                invalidateOnRefresh: true,
              },
            })
            .to(dspCard, {
              rotateX: -10,
              z: -50,
              autoAlpha: 0.72,
              ease: 'none',
            });
        }

        // Slide-in preset/macro & note rows (`slide-in-services.js`)
        gsap.utils.toArray<HTMLElement>('[data-atoll-slide-card]').forEach((card) => {
          const media = card.querySelector<HTMLElement>('.image_service');
          const bottomLine = card.querySelector<HTMLElement>('.line_item_serv');

          gsap.set(card, { xPercent: 60 });
          if (media) gsap.set(media, { width: '30%' });
          if (bottomLine) gsap.set(bottomLine, { width: '0%' });

          const slideTl = gsap.timeline({
            scrollTrigger: {
              trigger: card,
              scrub: true,
              start: 'top bottom+=80',
              end: 'top 86%',
              invalidateOnRefresh: true,
            },
          });

          slideTl.to(card, { xPercent: 0, ease: 'none' }, 0);
          if (media) {
            slideTl.to(media, { width: '100%', ease: 'none' }, 0);
          }
          if (bottomLine) {
            slideTl.to(bottomLine, { width: '100%', ease: 'none' }, 0.05);
          }
        });
      });
    });

    let prevW = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === prevW) return;
      prevW = window.innerWidth;
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        ScrollTrigger.refresh();
      }, 180);
    };
    window.addEventListener('resize', onResize);

    const refreshFrame = window.requestAnimationFrame(() => {
      ScrollTrigger.refresh();
    });

    return () => {
      window.cancelAnimationFrame(refreshFrame);
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      mm.revert();
      ctx.revert();
    };
  }, [bootComplete, reducedMotion]);

  const scrollToTop = useCallback(() => {
    if (!active || locked) return;
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { duration: 1.05 });
    } else {
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  }, [active, locked, reducedMotion]);

  return useMemo(
    () => ({
      lenisRef,
      miniDockVisible,
      scrollToTop,
    }),
    [miniDockVisible, scrollToTop]
  );
}

export const AtollScrollProvider: React.FC<{
  value: AtollScrollContextValue;
  children: React.ReactNode;
}> = ({ value, children }) =>
  React.createElement(AtollScrollContext.Provider, { value }, children);

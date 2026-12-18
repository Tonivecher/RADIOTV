import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { splitHeadingLinesWithMask } from '../../utils/splitText';

gsap.registerPlugin(ScrollTrigger);

interface AtollSplitHeadingProps {
  as?: 'h1' | 'h2' | 'h3' | 'span' | 'div';
  text: string;
  className?: string;
  id?: string;
  /** When true, triggers reveal as soon as `ready` becomes true instead of waiting for scroll. */
  immediate?: boolean;
  ready?: boolean;
  delay?: number;
}

/**
 * Atoll Digital `splittingLinesOverflow` Typography Reveal Component.
 * Splits heading into `.line` inside `.wrapper_line` (`overflow: hidden; display: block`),
 * starting from `yPercent: 160, rotate: 2` and gliding to `yPercent: 0, rotate: 0` on `power4.out`.
 */
export const AtollSplitHeading: React.FC<AtollSplitHeadingProps> = ({
  as: Tag = 'h2',
  text,
  className = '',
  id,
  immediate = false,
  ready = true,
  delay = 0,
}) => {
  const reducedMotion = Boolean(useReducedMotion());
  const hostRef = useRef<HTMLElement | null>(null);
  const hasRevealedRef = useRef(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || reducedMotion) {
      hasRevealedRef.current = true;
      return;
    }

    let splitState: ReturnType<typeof splitHeadingLinesWithMask> | null = null;
    let tween: gsap.core.Tween | null = null;
    let trigger: ScrollTrigger | null = null;
    let resizeTimer = 0;
    let lastWidth = window.innerWidth;

    const cleanupInstance = () => {
      trigger?.kill();
      trigger = null;
      tween?.kill();
      tween = null;
      splitState?.revert();
      splitState = null;
    };

    const runReveal = (lines: HTMLElement[]) => {
      hasRevealedRef.current = true;
      const isDesktop = window.innerWidth >= 1024;
      tween = gsap.to(lines, {
        yPercent: 0,
        rotate: 0,
        duration: 1.5,
        delay,
        stagger: isDesktop ? 0.2 : 0.1,
        ease: 'power4.out',
        overwrite: true,
      });
    };

    const setup = () => {
      cleanupInstance();
      el.textContent = text;
      gsap.set(el, { autoAlpha: 1 });

      // Ensure fonts/layout have non-zero width before splitting
      if (el.clientWidth === 0) {
        return;
      }

      splitState = splitHeadingLinesWithMask(el);
      const { lines } = splitState;
      if (!lines.length) return;

      if (hasRevealedRef.current) {
        gsap.set(lines, { yPercent: 0, rotate: 0 });
        return;
      }

      gsap.set(lines, { yPercent: 160, rotate: 2 });

      if (immediate) {
        if (ready) {
          runReveal(lines);
        }
      } else if (ready) {
        trigger = ScrollTrigger.create({
          trigger: el,
          start: 'top 90%',
          once: true,
          onEnter: () => runReveal(lines),
        });
      }
    };

    // Wait one animation frame if fonts are still settling
    const rafId = window.requestAnimationFrame(() => {
      setup();
    });

    const onResize = () => {
      if (window.innerWidth === lastWidth) return;
      lastWidth = window.innerWidth;
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        setup();
        ScrollTrigger.refresh();
      }, 180);
    };

    window.addEventListener('resize', onResize);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      cleanupInstance();
      el.textContent = text;
    };
  }, [Tag, text, immediate, ready, delay, reducedMotion]);

  const setRef = (node: HTMLElement | null) => {
    hostRef.current = node;
  };

  return React.createElement(
    Tag,
    {
      ref: setRef,
      id,
      className: `atoll-split-heading ${className}`.trim(),
      'data-splitting-lines-overflow': '',
      'data-anim-splitting-scroll': '',
    },
    text
  );
};

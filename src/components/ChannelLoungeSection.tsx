import { handleRadioGroupKeys } from '../utils/controlKeys';
import { usePlayerFold } from './PlayerFold';
import React, { useCallback, useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useI18n } from '../i18n/I18nContext';
import { localizeSetCode } from '../i18n/translations';
import { RadioChannelInfo } from '../types/radio';
import { AtollDistortionCanvas } from './AtollDistortionCanvas';
import { RadioWavePaths } from './RadioWavePaths';
import { FloatPanel } from './SpatialMotion';
import { AtollSplitHeading } from './living/AtollSplitHeading';
import { InteractiveNote } from './living/InteractiveNote';
import { SlideLabel } from './living/SlideLabel';

gsap.registerPlugin(ScrollTrigger);

interface ChannelLoungeSectionProps {
  active: boolean;
  channels: RadioChannelInfo[];
  channelId: string;
  onSelectChannel: (channelId: string) => void;
  children: React.ReactNode;
}

const CHANNEL_MEDIA_POSTERS: Record<string, string> = {
  'ch-main': '/media/evening-poster.jpg',
  'ch-deep': '/media/metro-entry-poster.jpg',
  'ch-afterglow': '/media/evening-poster.jpg',
};

export const ChannelLoungeSection: React.FC<ChannelLoungeSectionProps> = ({
  active,
  channels,
  channelId,
  onSelectChannel,
  children,
}) => {
  const reducedMotion = Boolean(useReducedMotion());
  const { locale, t, channelsCopy } = useI18n();
  const channelsFold = usePlayerFold('channels');
  const processBlockRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const spaceProbeRef = useRef<HTMLSpanElement | null>(null);
  const accordionStateRef = useRef({ p: 0 });
  const clickTweenRef = useRef<gsap.core.Tween | null>(null);
  const applyAccordionLayoutRef = useRef<() => void>(() => {});

  const handleRowPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || e.pointerType === 'touch') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
    const my = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
    e.currentTarget.style.setProperty('--mx', `${mx.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--my', `${my.toFixed(1)}%`);
  };

  // Horizontal Process Accordion on Vertical Scroll (`#process_block` in `horizontal-scroll-accordion.js`)
  useEffect(() => {
    const processBlock = processBlockRef.current;
    const listEl = listRef.current;
    if (!active || !processBlock || !listEl || channels.length < 2 || reducedMotion || channelsFold.closed) {
      return;
    }

    const mm = gsap.matchMedia();

    mm.add('(min-width: 1024px)', () => {
      const items = Array.from(listEl.querySelectorAll<HTMLElement>('.wrap_item_process'));
      if (items.length < 2) return;

      const descriptions = items.map((it) => it.querySelector<HTMLElement>('.description'));
      const count = items.length;

      let sizing: { spinePx: number; extraW: number } | null = null;
      const measureWidths = () => {
        const totalListW = listEl.clientWidth;
        if (totalListW <= 0) {
          sizing = null;
          return;
        }

        const computedList = window.getComputedStyle(listEl);
        const gapPx = parseFloat(computedList.columnGap || computedList.gap || '14') || 14;
        const probeW = spaceProbeRef.current
          ? parseFloat(window.getComputedStyle(spaceProbeRef.current).width)
          : 0;
        const spinePx = Math.max(
          112,
          Math.min(180, probeW > 0 ? probeW : window.innerWidth * 0.0965)
        );

        const availableForSpines = totalListW - gapPx * (count - 1);
        sizing = { spinePx, extraW: Math.max(0, availableForSpines - spinePx * count) };
      };

      const applyWidths = () => {
        if (!sizing) return;
        const { spinePx, extraW } = sizing;
        // Map normalized p in [0, 1] onto continuous weights w_0..w_{count-1} summing to 1
        const scaled = Math.max(0, Math.min(count - 1, accordionStateRef.current.p * (count - 1)));
        const weights = items.map((_, idx) => Math.max(0, 1 - Math.abs(scaled - idx)));
        const weightSum = weights.reduce((acc, v) => acc + v, 0) || 1;

        items.forEach((item, idx) => {
          const w = weights[idx] / weightSum;
          const width = `${(spinePx + extraW * w).toFixed(2)}px`;
          const compressed = w < 0.28 ? 'true' : 'false';
          if (item.style.width !== width) {
            item.style.width = width;
            item.style.flex = `0 0 ${width}`;
          }
          if (item.dataset.compressed !== compressed) item.dataset.compressed = compressed;

          const desc = descriptions[idx];
          if (desc) {
            const alpha = Math.max(0, Math.min(1, (w - 0.18) / 0.52));
            const opacity = String(Number(alpha.toFixed(3)));
            const visibility = alpha <= 0.02 ? 'hidden' : 'visible';
            if (desc.style.opacity !== opacity) desc.style.opacity = opacity;
            if (desc.style.visibility !== visibility) desc.style.visibility = visibility;
          }
        });
      };

      applyAccordionLayoutRef.current = applyWidths;

      // Sync initial expanded column with active channel
      const activeIdx = Math.max(
        0,
        channels.findIndex((c) => c.id === channelId)
      );
      accordionStateRef.current.p = count > 1 ? activeIdx / (count - 1) : 0;
      measureWidths();
      applyWidths();

      const syncRunwayHeight = () => {
        const panelEl = processBlock.querySelector<HTMLElement>('.process-sticky-viewport');
        const panelH = panelEl?.offsetHeight || 480;
        // Compact 440px vertical scrub runway: smooth 3-column accordion travel with zero dead blank void
        gsap.set(processBlock, {
          minHeight: `${Math.round(panelH + 440)}px`,
        });
      };
      syncRunwayHeight();

      const st = ScrollTrigger.create({
        trigger: processBlock,
        start: 'top top+=115',
        end: 'bottom bottom',
        scrub: true,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          clickTweenRef.current?.kill();
          accordionStateRef.current.p = self.progress;
          applyWidths();
        },
        onRefresh: () => {
          measureWidths();
          syncRunwayHeight();
          applyWidths();
        },
      });

      const ro = new ResizeObserver(() => {
        measureWidths();
        applyWidths();
      });
      ro.observe(listEl);
      if (spaceProbeRef.current) ro.observe(spaceProbeRef.current);

      return () => {
        ro.disconnect();
        st.kill();
        clickTweenRef.current?.kill();
        applyAccordionLayoutRef.current = () => {};
        gsap.set(processBlock, { clearProps: 'minHeight,height' });
        items.forEach((item, idx) => {
          item.style.width = '';
          item.style.flex = '';
          delete item.dataset.compressed;
          const desc = descriptions[idx];
          if (desc) {
            desc.style.opacity = '';
            desc.style.visibility = '';
          }
        });
      };
    });

    return () => {
      mm.revert();
    };
  }, [active, channels.length, reducedMotion, channelsFold.closed]);

  // Animate accordion smoothly when active channel changes (via header pills or clicking a spine)
  const focusAccordionColumn = useCallback(
    (targetIdx: number) => {
      if (!active || reducedMotion || window.innerWidth < 1024 || channels.length < 2 || channelsFold.closed) return;
      const targetP = targetIdx / (channels.length - 1);
      clickTweenRef.current?.kill();
      clickTweenRef.current = gsap.to(accordionStateRef.current, {
        p: targetP,
        duration: 0.72,
        ease: 'power4.out',
        onUpdate: () => applyAccordionLayoutRef.current(),
      });
    },
    [active, channels.length, reducedMotion, channelsFold.closed]
  );

  useEffect(() => {
    const idx = channels.findIndex((c) => c.id === channelId);
    if (idx >= 0) {
      focusAccordionColumn(idx);
    }
  }, [channelId, channels, focusAccordionColumn]);

  return (
    <section
      id="lounge-stage"
      className="scroll-reveal-section is-inview lounge-stage-section stack_cards_item"
      aria-label={t.lounge.sectionAria}
    >
      {/* Hidden CSS width probe (`9.65vw` compressed spine reference from Atoll `#space_accord_process`) */}
      <span id="space_accord_process" ref={spaceProbeRef} aria-hidden="true" />

      {/* Horizontal Scroll Accordion Runway (`#process_block`) */}
      <div id="process_block" ref={processBlockRef} className="atoll-process-runway">
        <div className="process-sticky-viewport">
          <FloatPanel className="lounge-telemetry-col lounge-accordion-panel" depth={1.1}>
            <RadioWavePaths channelId={channelId} />

            <div className="lounge-telemetry-header">
              <div className="lounge-telemetry-header__titles">
                <span className="section-eyebrow">
                  <span className="editorial-index num-tabular">03</span> · {t.lounge.eyebrow}
                </span>
                <AtollSplitHeading as="h2" text={t.lounge.heading} className="section-heading" />
              </div>
              <p className="lounge-telemetry-sub">{t.lounge.sub}</p>
              {channelsFold.button(t.lounge.heading)}
            </div>

            <div className="atoll-arch-line" data-line-width-anim="" aria-hidden="true" />

            <div
              {...channelsFold.panel}
              ref={listRef}
              className="channel-architecture-list atoll-horizontal-accordion"
              role="radiogroup"
              onKeyDown={handleRadioGroupKeys}
              aria-label={t.lounge.groupAria}
            >
              {channels.map((ch, idx) => {
                const isCurrent = channelId === ch.id;
                const numLabel = String(idx + 1).padStart(2, '0');
                const channelName = channelsCopy[ch.id]?.name || ch.name;
                const channelDesc = channelsCopy[ch.id]?.description || ch.description;

                return (
                  <div
                    key={ch.id}
                    role="radio"
                    tabIndex={isCurrent || (idx === 0 && !channels.some((item) => item.id === channelId)) ? 0 : -1}
                    aria-checked={isCurrent}
                    aria-label={channelName}
                    aria-description={channelDesc}
                    onFocus={(event) => {
                      if (event.currentTarget.matches(':focus-visible')) focusAccordionColumn(idx);
                    }}
                    data-distort-host=""
                    className={`channel-lens-row wrap_item_process living-hover-btn ${
                      isCurrent ? 'is-active' : ''
                    }`}
                    onPointerMove={handleRowPointerMove}
                    onClick={() => {
                      focusAccordionColumn(idx);
                      onSelectChannel(ch.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        focusAccordionColumn(idx);
                        onSelectChannel(ch.id);
                      }
                    }}
                  >
                    {isCurrent && (
                      <motion.span
                        layoutId="lounge-channel-indicator"
                        className="channel-lens-row__glow"
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 420, damping: 34 }
                        }
                        aria-hidden="true"
                      />
                    )}

                    {/* Persistent Spine Header (visible both when compressed to 9.65vw and when expanded) */}
                    <div className="channel-lens-row__left channel-spine-head">
                      <span className="channel-lens-row__freq editorial-index num-tabular">
                        {numLabel}
                      </span>
                      <strong className="channel-lens-row__name">{channelName}</strong>
                    </div>

                    {/* Expandable Description + WebGL Liquid Distortion Media Layer (`.description` fades autoAlpha 0 <-> 1) */}
                    <div className="description channel-lens-row__expanded">
                      <div className="channel-distort-media">
                        <AtollDistortionCanvas
                          active={active && !channelsFold.closed}
                          channelKey={ch.id}
                          imageSrc={CHANNEL_MEDIA_POSTERS[ch.id] || '/media/evening-poster.jpg'}
                        />
                        <div className="channel-distort-media__overlay">
                          <span className="channel-distort-media__tag num-tabular">
                            {localizeSetCode(ch.activeCode || `CH-${numLabel}`, locale)}
                            {ch.frequency ? ` · ${ch.frequency}` : ''}
                          </span>
                        </div>
                      </div>

                      <div className="channel-expanded-footer">
                        <span className="channel-lens-row__desc">{channelDesc}</span>
                        <span className="channel-lens-row__action">
                          <SlideLabel text={isCurrent ? t.lounge.selectedAction : t.lounge.listenAction} />
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </FloatPanel>
        </div>
      </div>

      {/* Studio Split Row: Sliding Interactive Note + Airy Glass Live Ether Chat */}
      <div className="lounge-split-grid lounge-bottom-studio">
        <div className="lounge-note-col">
          <InteractiveNote
            title={t.lounge.noteTitle}
            body={t.lounge.noteBody}
            secretHint={t.lounge.noteSecret}
          />
        </div>

        {/* Right Column: Airy Glass Live Ether Chat */}
        {children}
      </div>
    </section>
  );
};

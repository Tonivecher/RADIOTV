import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MutableRefObject } from 'react';
import {
  CABINS_CONFIG,
  FLAGSHIP_CABIN,
  ORBITAL_CALLOUT,
  SERVICES_CATALOG,
} from '../constants/cabins';
import type { CabinStep, Copy } from '../constants/cabins';
import type { CabinProjectionFrame, LockedCabinTarget } from '../river/scene';
import { cabinLabels } from '../i18n/cabins';
import { useI18n } from '../i18n/I18nContext';
import { CabinTouchIcon, STEP_ICONS } from './CabinTouchIcons';

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
// Non-uniform head-to-tail wave offsets for Markers 01..07 (shrinking gaps, <260ms total)
const MARKER_WAVE = [0, 0.055, 0.102, 0.142, 0.176, 0.204, 0.226] as const;

const cp = (ru: string, en: string): Copy => ({ ru, en });

function resolveStressMode(): 'normal' | 'worst' | 'empty' {
  if (typeof window === 'undefined') return 'normal';
  const isLocal =
    import.meta.env.DEV ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === 'localhost';
  if (!isLocal) return 'normal';
  const param = new URLSearchParams(window.location.search).get('cabinData');
  if (param === 'worst' || param === 'empty') return param;
  return 'normal';
}

function buildWorstCaseSteps(): CabinStep[] {
  return [
    {
      title: cp(
        'МАРШРУТИЗАЦИЯ МУЛЬТИРЕГИОНАЛЬНОГО VLESS-КОНТУРА',
        'MULTI-REGION VLESS REALITY ROUTING ARCHITECTURE'
      ),
      spoilerLabel: cp(
        'Разбор мультирегиональной конфигурации и DNS-утечек',
        'Multi-region routing & WebRTC leak diagnostics'
      ),
      body: cp(
        'Проверка экстремальной длины текста и неразрывных идентификаторов: https://gateway-eu-central-ams04.northwind-orbital-routing.example.com/v1/healthcheck?transport=vless-reality&sni=dl.google.com&fp=chrome. Закрепите единый выходной IPv4 для браузера и системного шелла, затем сверьте маршруты через curl -fsSL https://ifconfig.me/all.json перед авторизацией консольного агента.',
        'Stress-testing long prose and unbreakable endpoint strings: https://gateway-eu-central-ams04.northwind-orbital-routing.example.com/v1/healthcheck?transport=vless-reality&sni=dl.google.com&fp=chrome. Pin one dedicated IPv4 across browser and shell, then verify egress with curl -fsSL https://ifconfig.me/all.json prior to CLI login.'
      ),
      services: ['tonivpn', 'eu-vps', 'domain-reg', 'antidetect-proxy'],
    },
    {
      title: cp(
        'ВЫДЕЛЕННАЯ ЛИНИЯ ESIM И ДОМЕННАЯ ПОЧТА',
        'DEDICATED LONG-TERM ESIM & CUSTOM DOMAIN MAILBOX'
      ),
      spoilerLabel: cp('Защита от блокировки одноразовых номеров', 'Preventing disposable SMS lockouts'),
      body: cp(
        'Пример длинного почтового идентификатора: bartholomew.fitzgerald+openai-billing-alerts@northwind-industries-holdings.example.com. Не привязывайте платный тариф к арендованному на 15 минут номеру: повторный вызов 2FA при смене ноутбука отправит код на недоступную SIM.',
        'Realistic long email address check: bartholomew.fitzgerald+openai-billing-alerts@northwind-industries-holdings.example.com. Never bind a paid subscription to a 15-minute burner number that cannot receive future recovery codes.'
      ),
      services: ['sms-verify', 'travel-esim', 'domain-reg'],
    },
    {
      title: cp(
        'ВИРТУАЛЬНАЯ КАРТА 3DS И БЕЗНАЛОГОВЫЙ БИЛЛИНГ',
        'RELOADABLE 3D SECURE BIN & TAX-FREE ZIP MATCHING'
      ),
      spoilerLabel: cp('Индекс штата, проверочный холд и автосписания', 'Billing ZIP, auth hold & recurring charges'),
      body: cp(
        'Держите на балансе 25.00 USD с учётом проверочного холда платёжного шлюза и привязывайте индекс безналогового штата Delaware 19801-3409 или Oregon 97201-5512.',
        'Maintain a $25.00 USD buffer for authorization holds and pair US BIN cards with a tax-free ZIP such as Delaware 19801-3409 or Oregon 97201-5512.'
      ),
      services: ['virtual-card', 'crypto-exchange'],
    },
    {
      title: cp(
        'КОНСОЛЬНЫЙ АГЕНТ CODEX CLI И РЕЗЕРВНЫЙ ШЛЮЗ API',
        'CODEX CLI WORKSTATION AGENT & BACKUP API GATEWAY'
      ),
      spoilerLabel: cp('Команды терминала, переменные среды и config.toml', 'Shell commands, env vars & config.toml'),
      body: cp(
        'Глобальная установка пакета @openai/codex поверх Node.js 22.22+ с резервным профилем OpenRouter на случай исчерпания недельного лимита подписки.',
        'Global installation of @openai/codex on Node.js 22.22+ paired with a fallback OpenRouter profile when weekly subscription limits tighten.'
      ),
      services: ['llm-api', 'crypto-exchange', 'web-scraper', 'eu-vps'],
      terminalTabs: [
        {
          id: 'unix',
          label: cp('macOS / Linux Zsh', 'macOS / Linux Zsh'),
          code: 'npm install -g @openai/codex@latest\nexport OPENAI_BASE_URL="https://openrouter.example.org/api/v1/workspaces/production-cluster-eu-west-1"\ncodex --login && cd ~/projects/radiotv && codex',
        },
        {
          id: 'win',
          label: cp('Windows WSL2 Ubuntu', 'Windows WSL2 Ubuntu'),
          code: 'wsl --install -d Ubuntu-24.04\ncurl -fsSL https://deb.nodesource.example.org/setup_22.x | sudo -E bash -\nnpm install -g @openai/codex && codex --login',
        },
        {
          id: 'toml',
          label: cp('config.toml (профиль)', 'config.toml (profile)'),
          code: '# ~/.codex/config.toml\nmodel = "gpt-5-codex"\napproval_policy = "on-request"\nsandbox_mode = "workspace-write"\n[profiles.openrouter_fallback]\nbase_url = "https://openrouter.example.org/api/v1"\napi_key_env = "OPENROUTER_FALLBACK_API_KEY"',
        },
      ],
    },
  ];
}

function BroadcastBeacon({ className = '' }: { className?: string }) {
  return (
    <span className={'orbital-beacon ' + className} aria-hidden="true">
      <i className="orbital-beacon__dot" />
      <span className="orbital-beacon__bars">
        <b />
        <b />
        <b />
        <b />
      </span>
    </span>
  );
}

/**
 * Stage 1: Frameless optical callout under the broadcast title using
 * the bespoke Toni Vitra typeface and custom train composition icon.
 */
export function OrbitalCallout({
  disabled,
  onApproach,
}: {
  disabled?: boolean;
  onApproach: () => void;
}) {
  const { locale } = useI18n();
  const ribbonText = ORBITAL_CALLOUT.ribbon[locale];
  return (
    <button
      type="button"
      className="orbital-callout"
      disabled={disabled}
      onClick={onApproach}
    >
      <span className="orbital-callout__ticks orbital-callout__ticks--top" aria-hidden="true" />
      <span className="orbital-callout__ticker" aria-hidden="true">
        <span className="orbital-callout__track">
          <span>{ribbonText}</span>
          <span>{ribbonText}</span>
        </span>
      </span>
      <span className="orbital-callout__main">
        <BroadcastBeacon />
        <span className="orbital-callout__phrase">{ORBITAL_CALLOUT.phrase[locale]}</span>
        <span className="orbital-callout__cta">
          <CabinTouchIcon name="train" className="orbital-callout__icon" />
          <span>{ORBITAL_CALLOUT.action[locale]}</span>
        </span>
      </span>
      <span className="orbital-callout__ticks orbital-callout__ticks--bottom" aria-hidden="true" />
    </button>
  );
}

/**
 * Stage 2 & Stage 3:
 * - 'train': 7 Orbital Marquee Markers anchored above all 7 coaches.
 * - 0: Transparent capacitive touchscreen etched directly onto Cabin 01's bare window glass.
 */
export function CabinGlassStage({
  mode,
  reduced = false,
  sinkRef,
  escapeRef,
  onSelectMode,
  onReturnFocusToCallout,
}: {
  mode: LockedCabinTarget;
  reduced?: boolean;
  sinkRef: MutableRefObject<((frame: CabinProjectionFrame | null) => void) | null>;
  escapeRef?: MutableRefObject<(() => boolean) | null>;
  onSelectMode: (next: LockedCabinTarget) => void;
  onReturnFocusToCallout?: () => void;
}) {
  const { locale } = useI18n();
  const l = cabinLabels[locale];
  const stressMode = useMemo(resolveStressMode, []);

  const cabin = useMemo(() => {
    if (stressMode === 'empty') {
      return { ...FLAGSHIP_CABIN, steps: [] as CabinStep[] };
    }
    if (stressMode === 'worst') {
      return {
        ...FLAGSHIP_CABIN,
        title: cp(
          'КОНСОЛЬНЫЙ АГЕНТ CODEX И РЕЗЕРВНЫЙ ШЛЮЗ',
          'TERMINAL CODEX AGENT & BACKUP GATEWAY'
        ),
        markerTitle: cp(
          'КОНСОЛЬНЫЙ АГЕНТ CODEX И ШЛЮЗ',
          'TERMINAL CODEX AGENT & GATEWAY'
        ),
        steps: buildWorstCaseSteps(),
      };
    }
    return FLAGSHIP_CABIN;
  }, [stressMode]);

  const overviewRef = useRef<HTMLDivElement>(null);
  const markerRefs = useRef<(HTMLDivElement | null)[]>([]);
  const pillRefs = useRef<(HTMLElement | null)[]>([]);
  const stemRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const glassRef = useRef<HTMLElement>(null);
  const triggerRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const railTabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const codeTabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const collapseBtnRef = useRef<HTMLButtonElement>(null);

  const [openSpoiler, setOpenSpoiler] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<string>('unix');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [kbSwap, setKbSwap] = useState(false);

  const prevModeRef = useRef<LockedCabinTarget>(null);
  const modeRef = useRef<LockedCabinTarget>(mode);
  modeRef.current = mode;
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const returnFocusRef = useRef(onReturnFocusToCallout);
  returnFocusRef.current = onReturnFocusToCallout;
  const keyboardModalityRef = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ' || e.key === 'Escape' || e.key.startsWith('Arrow')) {
        keyboardModalityRef.current = true;
      }
    };
    const onPointer = () => {
      keyboardModalityRef.current = false;
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('touchstart', onPointer, true);
    window.addEventListener('mousedown', onPointer, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('touchstart', onPointer, true);
      window.removeEventListener('mousedown', onPointer, true);
    };
  }, []);

  // Reset spoiler ONLY when `mode` actually changes; transfer DOM focus only during keyboard navigation
  useEffect(() => {
    const prev = prevModeRef.current;
    if (prev === mode) return;
    prevModeRef.current = mode;
    setOpenSpoiler(null);
    setKbSwap(false);

    if (!keyboardModalityRef.current) return;

    if (mode === 'train') {
      window.requestAnimationFrame(() => {
        const markerBtn = pillRefs.current[0];
        if (markerBtn instanceof HTMLButtonElement) {
          markerBtn.focus({ preventScroll: true });
        }
      });
    } else if (typeof mode === 'number') {
      window.requestAnimationFrame(() => {
        const firstTrigger = triggerRefs.current[0];
        const fallbackCtrl = glassRef.current?.querySelector<HTMLButtonElement>('button.glass-touch-ctrl');
        (firstTrigger ?? fallbackCtrl)?.focus({ preventScroll: true });
      });
    } else if (mode === null && prev !== null) {
      returnFocusRef.current?.();
    }
  }, [mode]);

  // Layered Escape hook consumed by DriftStage before stepping camera mode
  useEffect(() => {
    if (!escapeRef) return;
    escapeRef.current = () => {
      if (typeof modeRef.current === 'number' && openSpoiler !== null) {
        const returningIndex = openSpoiler;
        keyboardModalityRef.current = true;
        setKbSwap(true);
        setOpenSpoiler(null);
        window.requestAnimationFrame(() => {
          triggerRefs.current[returningIndex]?.focus({ preventScroll: true });
        });
        return true;
      }
      return false;
    };
    return () => {
      escapeRef.current = null;
    };
  }, [escapeRef, openSpoiler]);

  useEffect(() => {
    if (!copiedId) return;
    const timer = window.setTimeout(() => setCopiedId(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedId]);

  useEffect(() => {
    sinkRef.current = (frame) => {
      const overviewEl = overviewRef.current;
      const glassEl = glassRef.current;
      const currentMode = modeRef.current;
      const isReduced = reducedRef.current;
      const vw = window.innerWidth || 1440;

      if (overviewEl) {
        const rawOverview = frame?.overviewAlpha ?? 0;
        const hudVisible = rawOverview > 0.02;
        overviewEl.style.opacity = hudVisible ? '1' : '0';

        if (frame && hudVisible) {
          const compact = vw < 860;
          const enteringTrain = currentMode === 'train';
          // Read safe-area horizontal margins once per frame via computed padding on overview bar
          const safeMargin = 12;

          for (let i = 0; i < CABINS_CONFIG.length; i++) {
            const node = markerRefs.current[i];
            const pill = pillRefs.current[i];
            const stem = stemRefs.current[i];
            const data = frame.markers[i];
            if (!node) continue;
            if (!data || !data.visible) {
              node.style.opacity = '0';
              if (pill instanceof HTMLButtonElement) pill.style.pointerEvents = 'none';
              continue;
            }

            // Non-uniform wave entrance when entering 'train'; simultaneous clean fade when leaving
            const wave = enteringTrain && !isReduced ? (MARKER_WAVE[i] ?? 0.22) : 0;
            const span = enteringTrain ? 0.46 : 0.56;
            const start = enteringTrain ? 0.1 + wave : 0.16;
            const mAlpha = isReduced
              ? rawOverview > 0.5
                ? 1
                : 0
              : clamp((rawOverview - start) / span);
            const settleLift =
              enteringTrain && !isReduced ? (1 - mAlpha) * (i === 0 ? 10 : 6) : 0;

            const tierLift = compact
              ? [28, 58, 26, 66, 24, 64, 30][i] ?? 32
              : i === 0
                ? 36
                : i % 2 === 0
                  ? 38
                  : 88;

            node.style.opacity = mAlpha.toFixed(3);
            const mx = data.x;
            const my = data.roofY;
            node.style.transform = `translate3d(${mx.toFixed(1)}px, ${(my + settleLift).toFixed(1)}px, 0)`;

            if (pill) {
              const halfSafe = Math.ceil((pill.offsetWidth || (i === 0 ? 230 : 80)) * 0.5);
              const minX = halfSafe + safeMargin;
              const maxX = Math.max(minX, vw - halfSafe - safeMargin);
              const clampedX = Math.min(Math.max(mx, minX), maxX);
              const shiftX = Math.round(clampedX - mx);
              pill.style.bottom = `${tierLift}px`;
              pill.style.transform = `translate3d(calc(-50% + ${shiftX}px), 0, 0)`;
              if (pill instanceof HTMLButtonElement) {
                pill.style.pointerEvents = enteringTrain && mAlpha > 0.08 ? 'auto' : 'none';
              }
            }
            if (stem) stem.style.height = `${tierLift}px`;
          }
        }
      }

      if (glassEl) {
        const g = frame?.glass;
        const rawGlass = frame?.glassAlpha ?? 0;
        const enteringGlass = typeof currentMode === 'number';
        const reveal =
          frame && g
            ? isReduced
              ? rawGlass > 0.5
                ? 1
                : 0
              : enteringGlass
                ? clamp((rawGlass - 0.52) / 0.42)
                : clamp((rawGlass - 0.64) / 0.32)
            : 0;
        if (g && reveal > 0.005) {
          const settled = rawGlass > 0.996;
          const lPos = settled ? Math.round(g.left) : Number(g.left.toFixed(2));
          const tPos = settled ? Math.round(g.top) : Number(g.top.toFixed(2));
          const wPx = Math.round(g.width);
          const hPx = Math.round(g.height);
          glassEl.style.transform = `translate3d(${lPos}px, ${tPos}px, 0)`;
          glassEl.style.width = `${wPx}px`;
          glassEl.style.height = `${hPx}px`;
          glassEl.style.opacity = reveal.toFixed(3);
          glassEl.style.pointerEvents = enteringGlass && reveal > 0.08 ? 'auto' : 'none';
        } else {
          glassEl.style.opacity = '0';
          glassEl.style.pointerEvents = 'none';
        }
      }
    };
    return () => {
      sinkRef.current = null;
    };
  }, [sinkRef]);

  async function copySnippet(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
    } catch {
      setCopiedId(id + ':err');
    }
  }

  function openSpoilerFromPointer(index: number, detail: number) {
    const fromKeyboard = detail === 0;
    setKbSwap(fromKeyboard);
    setOpenSpoiler(index);
    if (fromKeyboard) {
      window.requestAnimationFrame(() => {
        railTabRefs.current[index]?.focus({ preventScroll: true });
      });
    }
  }

  function closeSpoiler(detail: number) {
    const prevIdx = openSpoiler ?? 0;
    const fromKeyboard = detail === 0;
    setKbSwap(fromKeyboard);
    setOpenSpoiler(null);
    if (fromKeyboard) {
      window.requestAnimationFrame(() => {
        triggerRefs.current[prevIdx]?.focus({ preventScroll: true });
      });
    }
  }

  function handleRailKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, idx: number) {
    const total = cabin.steps.length;
    if (!total) return;
    let next = -1;
    if (event.key === 'ArrowRight') next = (idx + 1) % total;
    else if (event.key === 'ArrowLeft') next = (idx - 1 + total) % total;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = total - 1;
    if (next < 0) return;
    event.preventDefault();
    setKbSwap(true);
    setOpenSpoiler(next);
    railTabRefs.current[next]?.focus({ preventScroll: true });
  }

  function handleCodeTabKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    idx: number,
    tabList: NonNullable<CabinStep['terminalTabs']>
  ) {
    const total = tabList.length;
    if (!total) return;
    let next = -1;
    if (event.key === 'ArrowRight') next = (idx + 1) % total;
    else if (event.key === 'ArrowLeft') next = (idx - 1 + total) % total;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = total - 1;
    if (next < 0) return;
    event.preventDefault();
    setActiveTab(tabList[next].id);
    codeTabRefs.current[next]?.focus({ preventScroll: true });
  }

  const activeStep = openSpoiler !== null ? (cabin.steps[openSpoiler] ?? null) : null;
  const activeIcon = openSpoiler !== null ? (STEP_ICONS[openSpoiler] ?? 'tunnel') : 'tunnel';
  const tabs = activeStep?.terminalTabs;
  const currentTab = tabs?.find((t) => t.id === activeTab) ?? tabs?.[0];
  const copyState =
    currentTab && copiedId === currentTab.id
      ? 'ok'
      : currentTab && copiedId === currentTab.id + ':err'
        ? 'err'
        : 'idle';

  return (
    <div className="cabin-spatial-layer" data-mode={mode ?? 'roam'}>
      {/* Stage 2: 7-Car Train Overview */}
      <div
        ref={overviewRef}
        className="train-overview-hud"
        inert={mode !== 'train'}
      >
        <header className="train-overview-bar">
          <button
            type="button"
            className="train-release-touch"
            style={{ pointerEvents: mode === 'train' ? 'auto' : 'none' }}
            onClick={() => onSelectMode(null)}
          >
            <CabinTouchIcon name="close" />
            <span>{l.backToRoam}</span>
          </button>
        </header>

        <div className="train-markers-field" role="navigation" aria-label={l.guides}>
          {CABINS_CONFIG.map((item, i) => {
            const style = { '--cabin-accent': item.accent } as CSSProperties;
            const ready = item.prototypeReady;
            const markerTitle = (i === 0 ? cabin.markerTitle : item.markerTitle)[locale];
            const ribbon = item.markerRibbon[locale];
            return (
              <div
                key={item.number}
                ref={(el) => {
                  markerRefs.current[i] = el;
                }}
                className={'train-marker ' + (ready ? 'is-ready' : 'is-standby')}
                style={style}
              >
                <i className="train-marker__node" aria-hidden="true" />
                <span
                  ref={(el) => {
                    stemRefs.current[i] = el;
                  }}
                  className="train-marker__stem"
                  aria-hidden="true"
                />
                {ready ? (
                  <button
                    type="button"
                    ref={(el) => {
                      pillRefs.current[i] = el;
                    }}
                    className="train-marker__badge"
                    title={`${item.number} · ${markerTitle}`}
                    onClick={() => onSelectMode(i)}
                  >
                    <span className="train-marker__ticks train-marker__ticks--top" aria-hidden="true" />
                    <span className="train-marker__ribbon" aria-hidden="true">
                      <span className="train-marker__track">
                        <span>{ribbon}</span>
                        <span>{ribbon}</span>
                      </span>
                    </span>
                    <span className="train-marker__row">
                      <BroadcastBeacon className="orbital-beacon--compact" />
                      <strong className="train-marker__num">{item.number}</strong>
                      <span className="train-marker__title">{markerTitle}</span>
                      <CabinTouchIcon name="terminal" className="train-marker__glyph" />
                    </span>
                    <span className="train-marker__ticks train-marker__ticks--bottom" aria-hidden="true" />
                  </button>
                ) : (
                  <div
                    ref={(el) => {
                      pillRefs.current[i] = el;
                    }}
                    className="train-marker__badge train-marker__badge--standby"
                    aria-disabled="true"
                    title={`${item.number} · ${markerTitle}`}
                  >
                    <span className="train-marker__ticks train-marker__ticks--top" aria-hidden="true" />
                    <span className="train-marker__row">
                      <strong className="train-marker__num">{item.number}</strong>
                      <span className="train-marker__title">{markerTitle}</span>
                    </span>
                    <span className="train-marker__ticks train-marker__ticks--bottom" aria-hidden="true" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Stage 3: Pure Transparent Capacitive Touchscreen Directly on Cabin 01 Glass */}
      <section
        ref={glassRef}
        className="glass-touchscreen"
        data-kb={kbSwap || undefined}
        style={{ '--cabin-accent': cabin.accent } as CSSProperties}
        aria-label={cabin.title[locale]}
        inert={typeof mode !== 'number'}
      >
        <header className="glass-touch-head">
          <h2 className="glass-touch-title" title={cabin.title[locale]}>
            {cabin.title[locale]}
          </h2>
          <div className="glass-touch-controls">
            <button
              type="button"
              className="glass-touch-ctrl"
              onClick={() => onSelectMode('train')}
              aria-label={l.backToTrain}
              title={l.backToTrain}
            >
              <CabinTouchIcon name="train" />
              <span>{l.backToTrain}</span>
            </button>
            <button
              type="button"
              className="glass-touch-ctrl glass-touch-ctrl--icon"
              onClick={() => onSelectMode(null)}
              aria-label={l.backToRoam}
              title={l.backToRoam}
            >
              <CabinTouchIcon name="close" />
            </button>
          </div>
        </header>

        {cabin.steps.length === 0 ? (
          <div className="glass-touch-empty" role="status">
            <p>{cabin.result[locale] || l.emptyGlass}</p>
          </div>
        ) : activeStep === null ? (
          <div className="glass-touch-matrix">
            <i className="glass-touch-crosshair" aria-hidden="true" />
            {cabin.steps.map((step, i) => {
              const iconName = STEP_ICONS[i] ?? 'tunnel';
              const triggerText = step.spoilerLabel?.[locale] ?? l.expand;
              return (
                <article key={i} className="glass-touch-zone">
                  <div className="glass-touch-zone__inner">
                    <div className="glass-touch-zone__head">
                      <CabinTouchIcon name={iconName} className="glass-touch-zone__icon" />
                      <h3 title={step.title[locale]}>{step.title[locale]}</h3>
                    </div>

                    <div className="glass-touch-links">
                      {step.services.map((slug) => {
                        const svc = SERVICES_CATALOG[slug];
                        if (!svc) return null;
                        return (
                          <span
                            key={slug}
                            role="link"
                            aria-disabled="true"
                            className="glass-touch-link"
                            title={`${svc.label[locale]} · ${l.inactiveHint}`}
                          >
                            <CabinTouchIcon name="node" className="glass-touch-link__icon" />
                            <span>{svc.label[locale]}</span>
                          </span>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      ref={(el) => {
                        triggerRefs.current[i] = el;
                      }}
                      className="glass-touch-trigger"
                      aria-expanded={false}
                      title={triggerText}
                      onClick={(e) => openSpoilerFromPointer(i, e.detail)}
                    >
                      <CabinTouchIcon name="plus" className="glass-touch-trigger__icon" />
                      <span className="glass-touch-trigger__full">{triggerText}</span>
                      <span className="glass-touch-trigger__short">{l.expand}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="glass-touch-readout">
            <div className="glass-touch-rail">
              <div className="glass-touch-rail__zones" role="tablist" aria-label={cabin.title[locale]}>
                {cabin.steps.map((s, idx) => {
                  const ic = STEP_ICONS[idx] ?? 'tunnel';
                  const selected = openSpoiler === idx;
                  return (
                    <button
                      key={idx}
                      id={`cabin-step-tab-${idx}`}
                      ref={(el) => {
                        railTabRefs.current[idx] = el;
                      }}
                      type="button"
                      role="tab"
                      tabIndex={selected ? 0 : -1}
                      aria-selected={selected}
                      aria-controls="cabin-step-panel"
                      aria-label={s.title[locale]}
                      className={'glass-touch-rail__tab' + (selected ? ' is-active' : '')}
                      onClick={() => {
                        setKbSwap(false);
                        setOpenSpoiler(idx);
                      }}
                      onKeyDown={(e) => handleRailKeyDown(e, idx)}
                      title={s.title[locale]}
                    >
                      <CabinTouchIcon name={ic} />
                    </button>
                  );
                })}
              </div>
              <button
                ref={collapseBtnRef}
                type="button"
                className="glass-touch-collapse"
                aria-expanded={true}
                onClick={(e) => closeSpoiler(e.detail)}
              >
                <CabinTouchIcon name="minus" />
                <span>{l.collapse}</span>
              </button>
            </div>

            <div
              id="cabin-step-panel"
              role="tabpanel"
              aria-labelledby={`cabin-step-tab-${openSpoiler ?? 0}`}
              className="glass-touch-readout__scroll"
            >
              <div className="glass-touch-readout__lead">
                <div className="glass-touch-zone__head">
                  <CabinTouchIcon name={activeIcon} className="glass-touch-zone__icon" />
                  <h3 title={activeStep.title[locale]}>{activeStep.title[locale]}</h3>
                </div>
                <div className="glass-touch-links">
                  {activeStep.services.map((slug) => {
                    const svc = SERVICES_CATALOG[slug];
                    if (!svc) return null;
                    return (
                      <span
                        key={slug}
                        role="link"
                        aria-disabled="true"
                        className="glass-touch-link"
                        title={`${svc.label[locale]} · ${l.inactiveHint}`}
                      >
                        <CabinTouchIcon name="node" className="glass-touch-link__icon" />
                        <span>{svc.label[locale]}</span>
                      </span>
                    );
                  })}
                </div>
              </div>

              <p className="glass-touch-prose">{activeStep.body[locale]}</p>

              {tabs && currentTab && (
                <div className="glass-touch-code">
                  <div className="glass-touch-code__bar">
                    <div className="glass-touch-code__tabs" role="tablist">
                      {tabs.map((tab, tIdx) => {
                        const selected = currentTab.id === tab.id;
                        return (
                          <button
                            key={tab.id}
                            id={`cabin-code-tab-${tab.id}`}
                            ref={(el) => {
                              codeTabRefs.current[tIdx] = el;
                            }}
                            type="button"
                            role="tab"
                            tabIndex={selected ? 0 : -1}
                            aria-selected={selected}
                            aria-controls={`cabin-code-panel-${tab.id}`}
                            onClick={() => setActiveTab(tab.id)}
                            onKeyDown={(e) => handleCodeTabKeyDown(e, tIdx, tabs)}
                          >
                            {tab.label[locale]}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      className="glass-touch-code__copy"
                      onClick={() => copySnippet(currentTab.id, currentTab.code)}
                    >
                      <CabinTouchIcon name={copyState === 'ok' ? 'check' : 'copy'} />
                      <span className="glass-touch-copy-stack">
                        <span data-hidden={copyState !== 'idle' || undefined}>{l.copy}</span>
                        <span
                          data-hidden={copyState !== 'ok' || undefined}
                          aria-hidden={copyState !== 'ok' || undefined}
                        >
                          {l.copied}
                        </span>
                        <span
                          data-hidden={copyState !== 'err' || undefined}
                          aria-hidden={copyState !== 'err' || undefined}
                        >
                          {l.failed}
                        </span>
                      </span>
                    </button>
                  </div>
                  <div className="glass-touch-code__deck">
                    {tabs.map((tab) => {
                      const active = currentTab.id === tab.id;
                      return (
                        <pre
                          key={tab.id}
                          id={`cabin-code-panel-${tab.id}`}
                          role="tabpanel"
                          aria-labelledby={`cabin-code-tab-${tab.id}`}
                          data-active={active || undefined}
                          inert={!active}
                          className="glass-touch-code__pre"
                        >
                          <code>{tab.code}</code>
                        </pre>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

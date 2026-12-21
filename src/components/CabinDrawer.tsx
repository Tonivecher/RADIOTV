import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { CABINS_CONFIG, HUB_SERVICES, SERVICES_CATALOG } from '../constants/cabins';
import type { Category, Service } from '../constants/cabins';
import { cabinLabels } from '../i18n/cabins';
import { useI18n } from '../i18n/I18nContext';
import { safeStorage } from '../utils/storage';

const progressKey = 'radiotv_cabin_progress_v1';
const accent = (index: number) => ({ '--cabin-accent': CABINS_CONFIG[index].accent }) as CSSProperties;
type Props = { active: number | null; select: (index: number) => void };

function readProgress(): string[] {
  try {
    const saved: unknown = JSON.parse(safeStorage.getItem(progressKey) ?? '[]');
    return Array.isArray(saved) ? saved.filter(key => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

export function CabinRail({ active, select, inDrawer = false }: Props & { inDrawer?: boolean }) {
  const { locale } = useI18n();
  const l = cabinLabels[locale];
  const current = active === null ? null : CABINS_CONFIG[active];
  return (
    <nav className="cabin-rail" aria-label={l.guides}>
      <div className="cabin-train">
        {CABINS_CONFIG.map(({ index, number, title }) => {
          const label = l.car + ' ' + number + ' · ' + title[locale];
          return (
            <button type="button" key={number} style={accent(index)} data-car={number}
              aria-current={active === index || undefined} aria-label={label} title={label}
              aria-haspopup={inDrawer ? undefined : 'dialog'} onClick={() => select(index)}>
              {number}
              {!inDrawer && index === 6 && <span>{title[locale]}</span>}
            </button>
          );
        })}
      </div>
      {!inDrawer && current && (
        <button type="button" className="cabin-teaser" style={accent(current.index)}
          aria-haspopup="dialog" onClick={() => select(current.index)}>
          {l.car} {current.number} · {current.title[locale]} <span>{l.open} →</span>
        </button>
      )}
    </nav>
  );
}

type CopyFeedback = { id: string; status: 'copied' | 'failed' };
const ClipboardFeedback = createContext<{
  feedback: CopyFeedback | null;
  report: (next: CopyFeedback) => void;
} | null>(null);

function CopyScope({ children }: { children: ReactNode }) {
  const [feedback, report] = useState<CopyFeedback | null>(null);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => report(null), 2300);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  return <ClipboardFeedback.Provider value={{ feedback, report }}>{children}</ClipboardFeedback.Provider>;
}

function CopyButton({ value, promo = false }: { value: string; promo?: boolean }) {
  const { locale } = useI18n();
  const l = cabinLabels[locale];
  const id = useId();
  const { feedback, report } = useContext(ClipboardFeedback)!;
  const status = feedback?.id === id && feedback.status;
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      report({ id, status: 'copied' });
    } catch {
      report({ id, status: 'failed' });
    }
  }
  return (
    <button className="cabin-copy" type="button" onClick={copy} aria-live="polite">
      {promo && <code>{value}</code>}
      {status ? l[status] : promo ? l.promo : l.copy}
    </button>
  );
}

function ServiceLink({ service, index, step, promos }: {
  service: Service; index: number; step?: number; promos: Record<string, string>;
}) {
  const { locale } = useI18n();
  const l = cabinLabels[locale];
  const { slug, name, benefit } = service;
  const promoCode = promos[slug] ?? service.promoCode;
  const href = '/go/' + slug + '?cabin=' + (index + 1) + (step ? '&step=' + step : '') + '&locale=' + locale;
  return (
    <div className="cabin-offer">
      <a href={href} target="_blank" rel="noopener noreferrer" title={benefit[locale]}
        aria-label={l.go + ' · ' + name}>
        {step ? name : l.go} <span aria-hidden="true">↗</span>
      </a>
      {promoCode && <CopyButton key={promoCode} value={promoCode} promo />}
    </div>
  );
}

function ServiceHub({ select, promos }: Pick<Props, 'select'> & { promos: Record<string, string> }) {
  const { locale } = useI18n();
  const l = cabinLabels[locale];
  const [category, setCategory] = useState<Category | 'all'>('all');
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(query);
  const results = HUB_SERVICES.filter(s => {
    if (category !== 'all' && category !== s.category) return false;
    if ([s.name, s.slug, s.shortRole[locale], s.benefit[locale], s.ruPaymentInfo[locale], l.categories[s.category]]
      .some(matches)) return true;
    return s.usedInCabins.some(number => CABINS_CONFIG[number - 1].steps.some(step =>
      step.services.includes(s.slug) && (matches(step.title[locale]) || matches(step.body[locale]))
    ));
  });
  return (
    <>
      <input type="search" className="cabin-search" aria-label={l.search} placeholder={l.search}
        value={search} onChange={event => setSearch(event.currentTarget.value)} />
      <div className="cabin-filters" role="group" aria-label={l.filter}>
        {(Object.keys(l.categories) as (keyof typeof l.categories)[]).map(key => (
          <button type="button" key={key} aria-pressed={key === category}
            onClick={() => setCategory(key)}>{l.categories[key]}</button>
        ))}
      </div>
      <p className="cabin-count" role="status">{l.count} · {results.length} / {HUB_SERVICES.length}</p>
      {!results.length && (
        <div className="cabin-empty">
          {l.empty}
          <button type="button" onClick={() => { setSearch(''); setCategory('all'); }}>{l.clear}</button>
        </div>
      )}
      {results.map(service => (
        <article className="cabin-card cabin-service" key={service.slug}>
          <h3>{service.name} <span>· {service.shortRole[locale]}</span></h3>
          <p>{l.payment} · {service.ruPaymentInfo[locale]}</p>
          <div className="cabin-actions">
            <div className="cabin-related">
              {l.cars}
              {service.usedInCabins.map(number => (
                <button key={number} type="button" onClick={() => select(number - 1)}
                  title={CABINS_CONFIG[number - 1].title[locale]}>{CABINS_CONFIG[number - 1].number}</button>
              ))}
            </div>
            <ServiceLink service={service} index={6} promos={promos} />
          </div>
        </article>
      ))}
    </>
  );
}

export function CabinDrawer({ active, select, close }: Props & { active: number; close: () => void }) {
  const { locale } = useI18n();
  const l = cabinLabels[locale];
  const cabin = CABINS_CONFIG[active];
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(readProgress);
  const [promos, setPromos] = useState<Record<string, string>>({});
  const stepKey = (i: number) => cabin.number + '.' + (i + 1);
  const done = cabin.steps.filter((_, i) => progress.includes(stepKey(i))).length;

  useLayoutEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);
  useLayoutEffect(() => {
    content.current?.scrollTo(0, 0);
    dialog.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus({ preventScroll: true });
  }, [active]);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/cabins/promos', { signal: controller.signal, cache: 'no-store' })
      .then(response => response.ok ? response.json() : {})
      .then(data => { if (!controller.signal.aborted) setPromos(data); })
      .catch(() => { /* The guide and links also work without promo codes. */ });
    return () => controller.abort();
  }, []);

  function toggle(key: string) {
    const next = progress.includes(key) ? progress.filter(id => id !== key) : [...progress, key];
    setProgress(next);
    safeStorage.setItem(progressKey, JSON.stringify(next));
  }

  return (
    <dialog className="cabin-dialog" ref={dialog} aria-labelledby="cabin-title" style={accent(active)}
      onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <section className="cabin-drawer">
        <div className="cabin-toolbar">
          <CabinRail inDrawer active={active} select={select} />
          <button type="button" className="cabin-close" title={l.close} aria-label={l.close} onClick={close}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M4 4l12 12M4 16L16 4" />
            </svg>
          </button>
        </div>
        <div ref={content} className="cabin-content" key={cabin.number}>
          <header className="cabin-heading">
            <h2 id="cabin-title"><span>{cabin.number}</span>{cabin.title[locale]}</h2>
            <p>{cabin.result[locale]}</p>
            {cabin.steps.length > 0 && (
              <div className="cabin-progress" role="status">
                <progress value={done} max={cabin.steps.length} aria-label={cabin.title[locale]} />
                {done} / {cabin.steps.length} {l.steps}
              </div>
            )}
          </header>
          <CopyScope>
            {active === 6 && <ServiceHub select={select} promos={promos} />}
            {cabin.steps.map((step, i) => (
              <article key={stepKey(i)} className="cabin-card">
                <h3>
                  <label>
                    <span>{String(i + 1).padStart(2, '0')}</span>
                    {step.title[locale]}
                    <input type="checkbox" checked={progress.includes(stepKey(i))} onChange={() => toggle(stepKey(i))} />
                  </label>
                </h3>
                <p>{step.body[locale]}</p>
                {step.snippets?.map(snippet => (
                  <details key={snippet.title.en}>
                    <summary>{snippet.title[locale]}</summary>
                    <pre><code>{snippet.code}</code></pre>
                    <CopyButton value={snippet.code} />
                  </details>
                ))}
                {step.note && <p>{step.note[locale]}</p>}
                <div className="cabin-actions">
                  {step.services.map(slug => (
                    <ServiceLink key={slug} service={SERVICES_CATALOG[slug]} index={active} step={i + 1} promos={promos} />
                  ))}
                </div>
              </article>
            ))}
          </CopyScope>
          <p className="cabin-disclosure">{l.disclosure}</p>
        </div>
      </section>
    </dialog>
  );
}

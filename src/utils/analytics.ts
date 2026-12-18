/// <reference types="vite/client" />

const GA_MEASUREMENT_ID_RE = /^G-[A-Z0-9]+$/i;
const GTM_ID_RE = /^GTM-[A-Z0-9]+$/i;
const YANDEX_METRIKA_ID_RE = /^\d{5,12}$/;
const CLARITY_ID_RE = /^[a-z0-9]{6,20}$/i;

interface RadioRuntimeConfig {
  gaMeasurementId?: string;
  gtmId?: string;
  yandexMetrikaId?: string;
  clarityId?: string;
}

type GtagFn = (...args: unknown[]) => void;
type YmFn = (...args: unknown[]) => void;

interface WindowWithAnalytics extends Window {
  dataLayer?: unknown[];
  gtag?: GtagFn;
  ym?: YmFn & { a: IArguments[]; l: number };
  clarity?: ((...args: unknown[]) => void) & { q: IArguments[] };
}

export interface PageViewParams {
  page_title?: string;
  page_location?: string;
  page_path?: string;
  locale?: string;
  view?: string;
}

export type AnalyticsEventParams = Record<string, string | number | boolean>;

let initialized = false;
let resolvedGtmId = '';
let resolvedMeasurementId = '';
let resolvedYandexMetrikaId: number | null = null;

function getAnalyticsWindow(): WindowWithAnalytics | null {
  return typeof window === 'undefined' ? null : (window as WindowWithAnalytics);
}

function readRuntimeConfig(): RadioRuntimeConfig {
  try {
    return JSON.parse(document.getElementById('radiotv-analytics-config')?.textContent || '{}') ?? {};
  } catch {
    return {};
  }
}

function loadScript(src: string): void {
  const script = document.createElement('script');
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

function ensureGtagQueue(win: WindowWithAnalytics): GtagFn {
  win.dataLayer = win.dataLayer || [];
  if (typeof win.gtag === 'function') {
    return win.gtag;
  }
  // gtag.js and GTM require the Arguments object (not a rest Array) inside dataLayer.
  const gtag: GtagFn = function gtag() {
    win.dataLayer?.push(arguments);
  };
  win.gtag = gtag;
  return gtag;
}

// Call only from a consent flow after an explicit visitor choice.
export function startAnalyticsAfterConsent(consent: {
  analytics: boolean;
  sessionRecording: boolean;
}): void {
  const win = getAnalyticsWindow();
  if (!win || initialized || consent.analytics !== true) return;

  const config = readRuntimeConfig();
  const gtmId = consent.sessionRecording === true && GTM_ID_RE.test(config.gtmId || '')
    ? config.gtmId!.toUpperCase() : '';
  const measurementId = (config.gaMeasurementId || import.meta.env?.VITE_GA_MEASUREMENT_ID || '').trim();
  const yandexId = config.yandexMetrikaId || '';
  const clarityId = config.clarityId || '';
  initialized = true;
  resolvedGtmId = gtmId;
  resolvedMeasurementId = GA_MEASUREMENT_ID_RE.test(measurementId) ? measurementId.toUpperCase() : '';
  resolvedYandexMetrikaId = YANDEX_METRIKA_ID_RE.test(yandexId) ? Number(yandexId) : null;

  // A remote GTM container can include replay tags.
  if (gtmId) {
    ensureGtagQueue(win);
    win.dataLayer?.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    loadScript(`https://www.googletagmanager.com/gtm.js?id=${gtmId}`);
  } else if (resolvedMeasurementId) {
    const gtag = ensureGtagQueue(win);
    gtag('js', new Date());
    gtag('config', resolvedMeasurementId, { send_page_view: true });
    loadScript(`https://www.googletagmanager.com/gtag/js?id=${resolvedMeasurementId}`);
  }

  if (resolvedYandexMetrikaId !== null) {
    win.ym ??= Object.assign(function ym() {
      win.ym?.a.push(arguments);
    }, { a: [] as IArguments[], l: Date.now() });
    win.ym(resolvedYandexMetrikaId, 'init', {
      clickmap: true,
      trackLinks: true,
      accurateTrackBounce: true,
      webvisor: consent.sessionRecording === true,
    });
    loadScript('https://mc.yandex.ru/metrika/tag.js');
  }

  if (consent.sessionRecording === true && CLARITY_ID_RE.test(clarityId)) {
    win.clarity ??= Object.assign(function clarity() {
      win.clarity?.q.push(arguments);
    }, { q: [] as IArguments[] });
    loadScript(`https://www.clarity.ms/tag/${clarityId}`);
  }
}

function dispatchGtagEvent(
  win: WindowWithAnalytics,
  name: string,
  params?: AnalyticsEventParams
): void {
  if ((!resolvedGtmId && !resolvedMeasurementId) || typeof win.gtag !== 'function') {
    return;
  }
  try {
    win.gtag('event', name, params ? { ...params } : {});
  } catch {
    // Analytics must never interrupt playback or UI interactions.
  }
}

export function trackEvent(name: string, params?: AnalyticsEventParams): void {
  const win = getAnalyticsWindow();
  if (!win || !initialized) return;

  dispatchGtagEvent(win, name, params);

  if (resolvedYandexMetrikaId !== null && typeof win.ym === 'function') {
    try {
      if (params) {
        win.ym(resolvedYandexMetrikaId, 'reachGoal', name, { ...params });
      } else {
        win.ym(resolvedYandexMetrikaId, 'reachGoal', name);
      }
    } catch {
      // Analytics must never interrupt playback or UI interactions.
    }
  }
}

export function trackPageView(params: PageViewParams): void {
  const win = getAnalyticsWindow();
  if (!win || !initialized) return;

  const payload: AnalyticsEventParams = {};
  if (params.page_title) payload.page_title = params.page_title;
  if (params.page_location) payload.page_location = params.page_location;
  if (params.page_path) payload.page_path = params.page_path;
  if (params.locale) payload.locale = params.locale;
  if (params.view) payload.view = params.view;

  dispatchGtagEvent(win, 'page_view', payload);

  if (resolvedYandexMetrikaId !== null && typeof win.ym === 'function') {
    const pageLocation =
      params.page_location ||
      (typeof win.location !== 'undefined' ? win.location.href : '') ||
      params.page_path ||
      '/';
    const pageTitle =
      params.page_title || (typeof document !== 'undefined' ? document.title : '');
    try {
      win.ym(
        resolvedYandexMetrikaId,
        'hit',
        pageLocation,
        pageTitle ? { title: pageTitle } : undefined
      );
    } catch {
      // Analytics must never interrupt playback or UI interactions.
    }
  }
}

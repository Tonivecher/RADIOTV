/// <reference types="vite/client" />

const GA_MEASUREMENT_ID_RE = /^G-[A-Z0-9]+$/i;
const GTM_ID_RE = /^GTM-[A-Z0-9]+$/i;
const YANDEX_METRIKA_ID_RE = /^\d{5,12}$/;
const GTAG_SCRIPT_ATTR = 'data-radiotv-gtag';

interface RadioRuntimeConfig {
  gaMeasurementId?: string;
  gtmId?: string;
  yandexMetrikaId?: string;
  clarityId?: string;
}

type GtagFn = (...args: unknown[]) => void;
type YmFn = (...args: unknown[]) => void;

interface WindowWithAnalytics extends Window {
  __RADIOTV_CONFIG__?: RadioRuntimeConfig;
  dataLayer?: unknown[];
  gtag?: GtagFn;
  ym?: YmFn;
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

function readGtmId(): string {
  const win = getAnalyticsWindow();
  const runtimeId = win?.__RADIOTV_CONFIG__?.gtmId;
  const raw = String(runtimeId || '').trim();
  if (!raw || !GTM_ID_RE.test(raw)) {
    return '';
  }
  return raw.toUpperCase();
}

function readMeasurementId(): string {
  const win = getAnalyticsWindow();
  const runtimeId = win?.__RADIOTV_CONFIG__?.gaMeasurementId;
  const envId = import.meta.env.VITE_GA_MEASUREMENT_ID;
  const raw = String(runtimeId || envId || '').trim();
  if (!raw || !GA_MEASUREMENT_ID_RE.test(raw)) {
    return '';
  }
  return raw.toUpperCase();
}

function readYandexMetrikaId(): number | null {
  const win = getAnalyticsWindow();
  const runtimeId = win?.__RADIOTV_CONFIG__?.yandexMetrikaId;
  const raw = String(runtimeId || '').trim();
  if (!raw || !YANDEX_METRIKA_ID_RE.test(raw)) {
    return null;
  }
  const numericId = Number(raw);
  return Number.isSafeInteger(numericId) ? numericId : null;
}

function ensureGtagQueue(win: WindowWithAnalytics): GtagFn {
  win.dataLayer = win.dataLayer || [];
  if (typeof win.gtag === 'function') {
    return win.gtag;
  }
  // gtag.js and GTM require the Arguments object (not a rest Array) inside dataLayer.
  const gtag: GtagFn = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    win.dataLayer?.push(arguments);
  };
  win.gtag = gtag;
  return gtag;
}

export function initAnalytics(): void {
  const win = getAnalyticsWindow();
  if (!win || initialized) {
    return;
  }

  const gtmId = readGtmId();
  const measurementId = readMeasurementId();
  const yandexMetrikaId = readYandexMetrikaId();

  if (!gtmId && !measurementId && yandexMetrikaId === null) {
    return;
  }

  initialized = true;
  resolvedGtmId = gtmId;
  resolvedMeasurementId = measurementId;
  resolvedYandexMetrikaId = yandexMetrikaId;

  // When GTM is active, GTM manages the Google Tag; only ensure dataLayer + gtag bridge exist.
  if (gtmId) {
    ensureGtagQueue(win);
    return;
  }

  if (!measurementId) {
    return;
  }

  if (typeof win.gtag === 'function') {
    return;
  }

  const gtag = ensureGtagQueue(win);

  if (
    typeof document !== 'undefined' &&
    !document.querySelector(`script[${GTAG_SCRIPT_ATTR}="true"]`)
  ) {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    script.setAttribute(GTAG_SCRIPT_ATTR, 'true');
    document.head.appendChild(script);
  }

  gtag('js', new Date());
  gtag('config', measurementId, { send_page_view: true });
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
  if (!win) {
    return;
  }
  if (!initialized) {
    initAnalytics();
  }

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
  if (!win) {
    return;
  }
  if (!initialized) {
    initAnalytics();
  }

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

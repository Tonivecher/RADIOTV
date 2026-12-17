import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { trackEvent } from '../utils/analytics';
import { safeStorage } from '../utils/storage';
import {
  CHANNEL_TRANSLATIONS,
  LOCALE_STORAGE_KEY,
  PRESET_TRANSLATIONS,
  REACTION_LABELS,
  RadioLocale,
  UI_STRINGS,
  resolveInitialLocale,
  setCurrentLocaleModuleValue,
} from './translations';

const SITE_ORIGIN = 'https://radio.tonivecher.online';

function syncDocumentSeoMetadata(locale: RadioLocale): void {
  if (typeof document === 'undefined') {
    return;
  }
  const strings = UI_STRINGS[locale];
  document.documentElement.lang = locale;
  document.title = strings.pageTitle;

  const descriptionMeta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (descriptionMeta) {
    descriptionMeta.content = strings.metaDescription;
  }

  const canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonicalLink) {
    canonicalLink.href = locale === 'ru' ? `${SITE_ORIGIN}/?lang=ru` : `${SITE_ORIGIN}/`;
  }
}

export interface I18nContextValue {
  locale: RadioLocale;
  setLocale: (next: RadioLocale) => void;
  toggleLocale: () => void;
  t: (typeof UI_STRINGS)[RadioLocale];
  channelsCopy: (typeof CHANNEL_TRANSLATIONS)[RadioLocale];
  reactionLabels: (typeof REACTION_LABELS)[RadioLocale];
  presetCopy: (typeof PRESET_TRANSLATIONS)[RadioLocale];
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  setLocale: () => {},
  toggleLocale: () => {},
  t: UI_STRINGS.en,
  channelsCopy: CHANNEL_TRANSLATIONS.en,
  reactionLabels: REACTION_LABELS.en,
  presetCopy: PRESET_TRANSLATIONS.en,
});

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<RadioLocale>(() => {
    const initial = resolveInitialLocale();
    syncDocumentSeoMetadata(initial);
    return initial;
  });

  const setLocale = useCallback((next: RadioLocale) => {
    setLocaleState((prev) => {
      if (prev !== next) {
        trackEvent('language_switch', { from_locale: prev, to_locale: next });
      }
      setCurrentLocaleModuleValue(next);
      safeStorage.setItem(LOCALE_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next: RadioLocale = prev === 'en' ? 'ru' : 'en';
      trackEvent('language_switch', { from_locale: prev, to_locale: next });
      setCurrentLocaleModuleValue(next);
      safeStorage.setItem(LOCALE_STORAGE_KEY, next);
      return next;
    });
  }, []);

  useEffect(() => {
    setCurrentLocaleModuleValue(locale);
    syncDocumentSeoMetadata(locale);
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale,
      t: UI_STRINGS[locale],
      channelsCopy: CHANNEL_TRANSLATIONS[locale],
      reactionLabels: REACTION_LABELS[locale],
      presetCopy: PRESET_TRANSLATIONS[locale],
    }),
    [locale, setLocale, toggleLocale]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

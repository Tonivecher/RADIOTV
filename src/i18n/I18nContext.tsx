import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { trackEvent } from '../utils/analytics';
import { safeStorage } from '../utils/storage';
import { syncDocumentSeoMetadata } from './documentSeo';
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
  const [locale, setLocaleState] = useState<RadioLocale>(resolveInitialLocale);

  const localeRef = useRef(locale);
  const setLocale = useCallback((next: RadioLocale) => {
    const previous = localeRef.current;
    if (previous === next) return;
    localeRef.current = next;
    trackEvent('language_switch', { from_locale: previous, to_locale: next });
    setCurrentLocaleModuleValue(next);
    safeStorage.setItem(LOCALE_STORAGE_KEY, next);
    try {
      const url = new URL(window.location.href);
      if (next === 'ru') url.searchParams.set('lang', next);
      else url.searchParams.delete('lang');
      window.history.replaceState(window.history.state, '', url);
    } catch {
      // Sandboxed documents may disallow history changes.
    }
    setLocaleState(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(localeRef.current === 'en' ? 'ru' : 'en');
  }, [setLocale]);

  useEffect(() => {
    setCurrentLocaleModuleValue(locale);
    syncDocumentSeoMetadata(document, window.location.search, locale);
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

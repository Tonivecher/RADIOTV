import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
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
    if (typeof document !== 'undefined') {
      document.documentElement.lang = initial;
      document.title = UI_STRINGS[initial].pageTitle;
    }
    return initial;
  });

  const setLocale = useCallback((next: RadioLocale) => {
    setCurrentLocaleModuleValue(next);
    setLocaleState(next);
    safeStorage.setItem(LOCALE_STORAGE_KEY, next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next: RadioLocale = prev === 'en' ? 'ru' : 'en';
      setCurrentLocaleModuleValue(next);
      safeStorage.setItem(LOCALE_STORAGE_KEY, next);
      return next;
    });
  }, []);

  useEffect(() => {
    setCurrentLocaleModuleValue(locale);
    document.documentElement.lang = locale;
    document.title = UI_STRINGS[locale].pageTitle;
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

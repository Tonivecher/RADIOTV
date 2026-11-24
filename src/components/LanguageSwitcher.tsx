import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { RadioLocale } from '../i18n/translations';

interface LanguageSwitcherProps {
  variant?: 'header' | 'preloader';
  className?: string;
}

const LOCALES: readonly RadioLocale[] = ['en', 'ru'];

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  variant = 'header',
  className = '',
}) => {
  const { locale, setLocale, t } = useI18n();

  return (
    <div
      className={`lang-switcher lang-switcher--${variant} ${className}`.trim()}
      role="group"
      aria-label={t.langSwitchAria}
    >
      {LOCALES.map((code) => {
        const isActive = locale === code;
        return (
          <button
            key={code}
            type="button"
            data-lang={code}
            className={`lang-switcher__btn ${isActive ? 'is-active' : ''}`}
            aria-pressed={isActive}
            onClick={() => setLocale(code)}
          >
            {code.toUpperCase()}
          </button>
        );
      })}
    </div>
  );
};

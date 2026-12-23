import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { useMotionEnvironment } from './MotionEnvironment';
import '../styles/player-views.css';

const views = ['panorama', 'studio', 'waves'] as const;
export type PlayerView = (typeof views)[number];

const icons = [
  <path d="M2 5.5Q11 2 20 5.5v11Q11 13 2 16.5zM2 12l5-4 4 4 3-2 6 4" />,
  <>
    <circle cx="11" cy="11" r="8.5" />
    <circle cx="11" cy="11" r="2.4" />
    <path d="M5 11a6 6 0 0 1 6-6m0 12a6 6 0 0 0 6-6" />
  </>,
  <path d="M1 8q5-5 10 0t10 0M1 12q5-5 10 0t10 0M1 16q5-5 10 0t10 0" />,
];

const copy = {
  ru: {
    label: 'Режим плеера',
    names: ['Панорама', 'Студия', 'Волны'],
    loading: 'Загружаем волны...',
    paused: 'Для волн включи фон в студии.',
    reduced: 'Для волн разреши анимацию в настройках устройства.',
    unavailable: 'Не удалось открыть волны. Нужен WebGL 2.',
    close: 'Закрыть',
  },
  en: {
    label: 'Player view',
    names: ['Panorama', 'Studio', 'Waves'],
    loading: 'Loading waves...',
    paused: 'Turn on the studio background to use Waves.',
    reduced: 'Allow motion in your device settings to use Waves.',
    unavailable: 'Waves requires WebGL 2.',
    close: 'Dismiss',
  },
};

interface Props {
  current: PlayerView;
  loading: boolean;
  failed: boolean;
  onSelect: (next: PlayerView) => void;
  onDismiss: () => void;
}

export function PlayerViews({ current, loading, failed, onSelect, onDismiss }: Props) {
  const { locale } = useI18n();
  const { motionPaused, reducedMotion } = useMotionEnvironment();
  const t = copy[locale];
  const [blocked, setBlocked] = useState<'paused' | 'reduced' | null>(null);
  const dismiss = () => {
    setBlocked(null);
    onDismiss();
  };
  useEffect(() => {
    if (!blocked && !failed) return;
    const timer = window.setTimeout(dismiss, 5000);
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dismiss();
      }
    };
    window.addEventListener('keydown', close, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', close, true);
    };
  }, [blocked, failed]);

  return (
    <div className="player-views" data-view={current}>
      <nav aria-label={t.label}>
        <i aria-hidden="true" />
        {views.map((view, i) => (
          <button
            key={view}
            type="button"
            data-view={view}
            aria-pressed={current === view}
            aria-busy={(view === 'waves' && loading) || undefined}
            onClick={() => {
              dismiss();
              if (view === 'waves' && motionPaused) {
                setBlocked(reducedMotion ? 'reduced' : 'paused');
              } else if (current !== view) onSelect(view);
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 22 22"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.45"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {icons[i]}
            </svg>
            {t.names[i]}
          </button>
        ))}
      </nav>
      {(loading || failed || blocked) && (
        <div className="player-view-notice" role="status">
          {loading
            ? t.loading
            : failed
              ? reducedMotion
                ? t.reduced
                : t.unavailable
              : blocked && t[blocked]}
          <button type="button" aria-label={t.close} onClick={dismiss}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}

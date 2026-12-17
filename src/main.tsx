import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { I18nProvider } from './i18n/I18nContext';
import { UI_STRINGS, getCurrentLocale, resolveInitialLocale } from './i18n/translations';
import { initAnalytics } from './utils/analytics';
import './styles/themes.css';
import './styles/player.css';

document.documentElement.classList.add('js');
resolveInitialLocale();
initAnalytics();

class StartupBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) {
      return this.props.children;
    }
    const copy = UI_STRINGS[getCurrentLocale()];
    return (
      <div
        role="alert"
        style={{
          minHeight: '100svh',
          display: 'grid',
          placeContent: 'center',
          gap: 16,
          padding: 24,
          textAlign: 'center',
          color: '#dfd3c0',
          background: '#29251f',
        }}
      >
        <p>{copy.startupCrash}</p>
        <a style={{ color: 'inherit' }} href={`/lite.html?lang=${getCurrentLocale()}`}>{copy.boot.lite}</a>
        <button type="button" onClick={() => window.location.reload()}>
          {copy.retryLoad}
        </button>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <StartupBoundary>
        <App />
      </StartupBoundary>
    </I18nProvider>
  </React.StrictMode>
);

import { inlineButton, replyButton, copyTextButton } from './telegram.mjs';

export const MENU_LABELS = {
  SUMMARY: '📊 Главная сводка',
  LIVE: '📻 Эфир сейчас',
  TRAFFIC: '📈 Трафик и цели',
  SEO: '🔍 Поиск и SEO',
  UX: '🎯 Clarity и скорость',
  SETTINGS: '⚙️ Автоотчёты',
};

export function buildMainReplyKeyboard() {
  return {
    keyboard: [
      [
        replyButton(MENU_LABELS.SUMMARY, 'primary'),
        replyButton(MENU_LABELS.LIVE, 'success'),
      ],
      [
        replyButton(MENU_LABELS.TRAFFIC, 'primary'),
        replyButton(MENU_LABELS.SEO, 'primary'),
      ],
      [
        replyButton(MENU_LABELS.UX, 'primary'),
        replyButton(MENU_LABELS.SETTINGS),
      ],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

export function buildNavFooterRow({ includeBack = true } = {}) {
  const row = [];
  if (includeBack) {
    row.push(inlineButton('← Назад', { callbackData: 'nav:back' }));
  }
  row.push(inlineButton('🏠 Главное меню', { callbackData: 'menu:home' }));
  row.push(inlineButton('✖ Скрыть', { callbackData: 'msg:hide' }));
  return row;
}

export function buildExternalLinks(config) {
  const siteRoot = `${config.siteUrl}/`;
  return {
    site: config.siteUrl,
    ga4: `https://analytics.google.com/analytics/web/#/p${encodeURIComponent(config.ga4PropertyId)}/reports/intelligenthome`,
    gsc: `https://search.google.com/search-console?resource_id=${encodeURIComponent(config.gscSiteUrl)}`,
    metrika: `https://metrika.yandex.ru/dashboard?id=${encodeURIComponent(config.yandexMetrikaId)}`,
    webmaster: `https://webmaster.yandex.ru/site/${encodeURIComponent(config.yandexWebmasterHost)}/dashboard/`,
    clarity: `https://clarity.microsoft.com/projects/view/${encodeURIComponent(config.clarityProjectId)}/dashboard`,
    bing: `https://www.bing.com/webmasters/home?siteUrl=${encodeURIComponent(siteRoot)}`,
  };
}

function periodBtn(label, prefix, value, activePeriod) {
  const isActive = value === activePeriod;
  return inlineButton(isActive ? `● ${label}` : label, {
    callbackData: `${prefix}:${value}`,
    style: isActive ? 'primary' : null,
  });
}

export function buildSummaryKeyboard(config, { period = '7d', snapshotText = '' } = {}) {
  const links = buildExternalLinks(config);
  const rows = [
    [
      periodBtn('24ч', 'summary', '1d', period),
      periodBtn('7 дней', 'summary', '7d', period),
      periodBtn('30 дней', 'summary', '30d', period),
    ],
    [
      inlineButton('📻 Эфир', { callbackData: 'radio:live', style: 'success' }),
      inlineButton('📈 Трафик', { callbackData: `traffic:${period}`, style: 'primary' }),
      inlineButton('🔍 SEO', { callbackData: 'seo:overview', style: 'primary' }),
    ],
    [
      inlineButton('🎯 Clarity', { callbackData: 'ux:clarity', style: 'primary' }),
      inlineButton('⚡ PageSpeed', { callbackData: 'ux:speed', style: 'primary' }),
      inlineButton('⚙️ Настройки', { callbackData: 'settings:main' }),
    ],
  ];

  const copyBtn = copyTextButton('📋 Скопировать статус', snapshotText);
  if (copyBtn) {
    rows.push([
      copyBtn,
      inlineButton('🌐 Открыть радио', { url: links.site }),
    ]);
  } else {
    rows.push([inlineButton('🌐 Открыть радио', { url: links.site })]);
  }

  rows.push([
    inlineButton('🔄 Обновить', { callbackData: `summary:${period}`, style: 'success' }),
    inlineButton('✖ Скрыть', { callbackData: 'msg:hide' }),
  ]);

  return { inline_keyboard: rows };
}

export function buildRadioKeyboard(config, { tab = 'live' } = {}) {
  const links = buildExternalLinks(config);
  return {
    inline_keyboard: [
      [
        inlineButton(tab === 'live' ? '● Каналы' : 'Каналы', {
          callbackData: 'radio:live',
          style: tab === 'live' ? 'success' : null,
        }),
        inlineButton(tab === 'chat' ? '● Чат' : 'Чат', {
          callbackData: 'radio:chat',
          style: tab === 'chat' ? 'primary' : null,
        }),
        inlineButton(tab === 'moments' ? '● Моменты' : 'Моменты', {
          callbackData: 'radio:moments',
          style: tab === 'moments' ? 'primary' : null,
        }),
      ],
      [
        inlineButton('🔄 Обновить эфир', { callbackData: `radio:${tab}`, style: 'success' }),
        inlineButton('🌐 Открыть радио', { url: links.site }),
      ],
      buildNavFooterRow({ includeBack: true }),
    ],
  };
}

export function buildTrafficKeyboard(config, { period = '7d', tab = 'overview' } = {}) {
  const links = buildExternalLinks(config);
  const periodPrefix = tab === 'overview' ? 'traffic' : `traffic:${tab}`;
  return {
    inline_keyboard: [
      [
        periodBtn('24ч', periodPrefix, '1d', period),
        periodBtn('7 дней', periodPrefix, '7d', period),
        periodBtn('30 дней', periodPrefix, '30d', period),
      ],
      [
        inlineButton(tab === 'overview' ? '● Сводка' : 'Сводка', {
          callbackData: `traffic:${period}`,
          style: tab === 'overview' ? 'primary' : null,
        }),
        inlineButton(tab === 'channels' ? '● Каналы/DSP' : 'Каналы/DSP', {
          callbackData: `traffic:channels:${period}`,
          style: tab === 'channels' ? 'primary' : null,
        }),
      ],
      [
        inlineButton(tab === 'ga4' ? '● GA4 воронка' : 'GA4 воронка', {
          callbackData: `traffic:ga4:${period}`,
          style: tab === 'ga4' ? 'primary' : null,
        }),
        inlineButton(tab === 'metrika' ? '● Метрика' : 'Метрика', {
          callbackData: `traffic:metrika:${period}`,
          style: tab === 'metrika' ? 'primary' : null,
        }),
      ],
      [
        inlineButton('📊 Открыть GA4', { url: links.ga4 }),
        inlineButton('🟡 Открыть Метрику', { url: links.metrika }),
      ],
      buildNavFooterRow({ includeBack: true }),
    ],
  };
}

export function buildSeoKeyboard(config, { tab = 'overview', snapshotText = '' } = {}) {
  const links = buildExternalLinks(config);
  const rows = [
    [
      inlineButton(tab === 'overview' ? '● Обзор SEO' : 'Обзор SEO', {
        callbackData: 'seo:overview',
        style: tab === 'overview' ? 'primary' : null,
      }),
      inlineButton(tab === 'audit' ? '● Техаудит' : 'Техаудит', {
        callbackData: 'seo:audit',
        style: tab === 'audit' ? 'primary' : null,
      }),
    ],
    [
      inlineButton(tab === 'gsc' ? '● Google Search' : 'Google Search', {
        callbackData: 'seo:gsc',
        style: tab === 'gsc' ? 'primary' : null,
      }),
      inlineButton(tab === 'search_engines' ? '● Яндекс + Bing' : 'Яндекс + Bing', {
        callbackData: 'seo:search_engines',
        style: tab === 'search_engines' ? 'primary' : null,
      }),
    ],
    [
      inlineButton('🚀 Отправить в IndexNow', {
        callbackData: 'seo:indexnow',
        style: 'success',
      }),
    ],
    [
      inlineButton('GSC', { url: links.gsc }),
      inlineButton('Я.Вебмастер', { url: links.webmaster }),
      inlineButton('Bing', { url: links.bing }),
    ],
  ];

  const copyBtn = copyTextButton('📋 Скопировать SEO-резюме', snapshotText);
  if (copyBtn) {
    rows.push([copyBtn]);
  }

  rows.push(buildNavFooterRow({ includeBack: true }));
  return { inline_keyboard: rows };
}

export function buildUxKeyboard(config, { tab = 'clarity' } = {}) {
  const links = buildExternalLinks(config);
  return {
    inline_keyboard: [
      [
        inlineButton(tab === 'clarity' ? '● Clarity UX' : 'Clarity UX', {
          callbackData: 'ux:clarity',
          style: tab === 'clarity' ? 'primary' : null,
        }),
        inlineButton(tab === 'speed' ? '● PageSpeed' : 'PageSpeed', {
          callbackData: 'ux:speed',
          style: tab === 'speed' ? 'primary' : null,
        }),
      ],
      [
        inlineButton('🔄 Перемерить', {
          callbackData: tab === 'clarity' ? 'ux:clarity' : 'ux:speed:refresh',
          style: 'success',
        }),
        inlineButton('🎯 Открыть Clarity', { url: links.clarity }),
      ],
      buildNavFooterRow({ includeBack: true }),
    ],
  };
}

export function buildSettingsKeyboard(settings) {
  const digestOn = Boolean(settings.digest_enabled);
  const weeklyOn = Boolean(settings.weekly_enabled);
  const alertsOn = Boolean(settings.alerts_enabled);
  const isLiveTone = settings.tone !== 'business';
  const hour = Number(settings.digest_hour_msk ?? 9);

  return {
    inline_keyboard: [
      [
        inlineButton(
          digestOn ? '🟢 Утренний дайджест: ВКЛ' : '⚪ Утренний дайджест: ВЫКЛ',
          { callbackData: 'settings:toggle_digest', style: digestOn ? 'success' : null }
        ),
      ],
      [
        inlineButton(hour === 8 ? '● 08:30 МСК' : '08:30 МСК', {
          callbackData: 'settings:digest_hour:8',
          style: hour === 8 ? 'primary' : null,
        }),
        inlineButton(hour === 9 ? '● 09:30 МСК' : '09:30 МСК', {
          callbackData: 'settings:digest_hour:9',
          style: hour === 9 ? 'primary' : null,
        }),
        inlineButton(hour === 11 ? '● 11:30 МСК' : '11:30 МСК', {
          callbackData: 'settings:digest_hour:11',
          style: hour === 11 ? 'primary' : null,
        }),
        inlineButton(hour === 20 ? '● 20:30 МСК' : '20:30 МСК', {
          callbackData: 'settings:digest_hour:20',
          style: hour === 20 ? 'primary' : null,
        }),
      ],
      [
        inlineButton(
          weeklyOn ? '🟢 Итоги недели (Пн): ВКЛ' : '⚪ Итоги недели (Пн): ВЫКЛ',
          { callbackData: 'settings:toggle_weekly', style: weeklyOn ? 'success' : null }
        ),
      ],
      [
        inlineButton(
          alertsOn ? '🟢 24/7 Watchdog алерты: ВКЛ' : '⚪ 24/7 Watchdog алерты: ВЫКЛ',
          { callbackData: 'settings:toggle_alerts', style: alertsOn ? 'success' : null }
        ),
      ],
      [
        inlineButton(
          isLiveTone ? '🔥 Тон: Живой свой (сменить)' : '💼 Тон: Деловой (сменить)',
          { callbackData: 'settings:toggle_tone', style: 'primary' }
        ),
      ],
      [
        inlineButton('🔌 Статус источников', { callbackData: 'settings:sources', style: 'primary' }),
        inlineButton('📨 Тест дайджеста', { callbackData: 'settings:test_digest', style: 'success' }),
      ],
      buildNavFooterRow({ includeBack: true }),
    ],
  };
}

export function buildSourcesKeyboard(config) {
  const links = buildExternalLinks(config);
  const copyIds = copyTextButton(
    '📋 Скопировать ID счётчиков',
    `GA4:${config.ga4PropertyId} | GTM:${config.gtmId} | YM:${config.yandexMetrikaId} | Clarity:${config.clarityProjectId}`
  );
  const rows = [
    [
      inlineButton('GA4', { url: links.ga4 }),
      inlineButton('GSC', { url: links.gsc }),
      inlineButton('Метрика', { url: links.metrika }),
    ],
    [
      inlineButton('Я.Вебмастер', { url: links.webmaster }),
      inlineButton('Clarity', { url: links.clarity }),
      inlineButton('Bing', { url: links.bing }),
    ],
  ];
  if (copyIds) rows.push([copyIds]);
  rows.push(buildNavFooterRow({ includeBack: true }));
  return { inline_keyboard: rows };
}

export function buildApprovalKeyboard(userId) {
  return {
    inline_keyboard: [
      [
        inlineButton('✅ Разрешить', {
          callbackData: `approve:${userId}`,
          style: 'success',
        }),
        inlineButton('🚫 Заблокировать', {
          callbackData: `block:${userId}`,
          style: 'danger',
        }),
      ],
    ],
  };
}

export function buildWatchdogAlertKeyboard() {
  return {
    inline_keyboard: [
      [
        inlineButton('🔄 Перепроверить', { callbackData: 'seo:audit', style: 'primary' }),
        inlineButton('📻 Проверить эфир', { callbackData: 'radio:live', style: 'success' }),
      ],
      [
        inlineButton('🏠 Главное меню', { callbackData: 'menu:home' }),
        inlineButton('✖ Скрыть', { callbackData: 'msg:hide' }),
      ],
    ],
  };
}

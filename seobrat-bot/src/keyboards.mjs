import { inlineButton, replyButton, copyTextButton } from './telegram.mjs';
import { getIndexNowPayload } from './collectors/indexnow.mjs';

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

export function buildProjectSwitcherRow(projects, activeProjectId) {
  if (!Array.isArray(projects) || projects.length <= 1) return null;
  return projects.slice(0, 4).map((project) => {
    const active = project.id === activeProjectId;
    const prefix = project.icon ? `${project.icon} ` : '';
    return inlineButton(
      active ? `● ${prefix}${project.shortName || project.name}` : `${prefix}${project.shortName || project.name}`,
      {
        callbackData: `project:set:${project.id}`,
        style: active ? 'primary' : null,
      }
    );
  });
}

export function buildExternalLinks(config) {
  const siteRoot = config.siteUrl ? `${config.siteUrl}/` : null;
  return {
    site: config.siteUrl || null,
    ga4: config.ga4PropertyId
      ? `https://analytics.google.com/analytics/web/#/p${encodeURIComponent(config.ga4PropertyId)}/reports/intelligenthome`
      : null,
    gsc: config.gscSiteUrl
      ? `https://search.google.com/search-console?resource_id=${encodeURIComponent(config.gscSiteUrl)}`
      : null,
    metrika: config.yandexMetrikaId
      ? `https://metrika.yandex.ru/dashboard?id=${encodeURIComponent(config.yandexMetrikaId)}`
      : null,
    webmaster: config.yandexWebmasterHost
      ? `https://webmaster.yandex.ru/site/${encodeURIComponent(config.yandexWebmasterHost)}/dashboard/`
      : null,
    clarity: config.clarityProjectId
      ? `https://clarity.microsoft.com/projects/view/${encodeURIComponent(config.clarityProjectId)}/dashboard`
      : null,
    bing: config.bingApiKey && siteRoot
      ? `https://www.bing.com/webmasters/home?siteUrl=${encodeURIComponent(siteRoot)}`
      : null,
    direct: config.hasDirect ? 'https://direct.yandex.ru/' : null,
  };
}

function periodBtn(label, prefix, value, activePeriod) {
  const isActive = value === activePeriod;
  return inlineButton(isActive ? `● ${label}` : label, {
    callbackData: `${prefix}:${value}`,
    style: isActive ? 'primary' : null,
  });
}

export function buildSummaryKeyboard(config, { period = '7d', snapshotText = '', projects = null } = {}) {
  const links = buildExternalLinks(config);
  const rows = [];
  const switcher = buildProjectSwitcherRow(projects || config.projects, config.id);
  if (switcher) rows.push(switcher);

  rows.push([
    periodBtn('24ч', 'summary', '1d', period),
    periodBtn('7 дней', 'summary', '7d', period),
    periodBtn('30 дней', 'summary', '30d', period),
  ]);

  const primaryRow = [];
  if (config.hasRadio) {
    primaryRow.push(inlineButton('📻 Эфир', { callbackData: 'radio:live', style: 'success' }));
  } else if (config.hasProduct) {
    primaryRow.push(inlineButton('🎛 Студия', { callbackData: 'product:status', style: 'success' }));
  } else {
    primaryRow.push(inlineButton('🔌 Источники', { callbackData: 'settings:sources', style: 'success' }));
  }
  primaryRow.push(
    inlineButton('📈 Трафик', { callbackData: `traffic:${period}`, style: 'primary' }),
    inlineButton('🔍 SEO', { callbackData: 'seo:overview', style: 'primary' })
  );
  rows.push(primaryRow);

  const secondaryRow = [];
  if (config.hasDirect) {
    secondaryRow.push(inlineButton('💰 Директ', { callbackData: `traffic:direct:${period}`, style: 'primary' }));
  } else if (config.hasProduct) {
    secondaryRow.push(inlineButton('🧪 A/B-тест', { callbackData: 'product:ab', style: 'primary' }));
  } else {
    secondaryRow.push(inlineButton('🎯 Clarity', { callbackData: 'ux:clarity', style: 'primary' }));
  }
  secondaryRow.push(
    inlineButton('⚡ PageSpeed', { callbackData: 'ux:speed', style: 'primary' }),
    inlineButton('⚙️ Настройки', { callbackData: 'settings:main' })
  );
  rows.push(secondaryRow);

  const copyBtn = copyTextButton('📋 Скопировать статус', snapshotText);
  const siteRow = [];
  if (copyBtn) siteRow.push(copyBtn);
  if (links.site) siteRow.push(inlineButton('🌐 Открыть сайт', { url: links.site }));
  if (siteRow.length > 0) rows.push(siteRow);

  rows.push([
    inlineButton('🔄 Обновить', { callbackData: `summary:${period}`, style: 'success' }),
    inlineButton('✖ Скрыть', { callbackData: 'msg:hide' }),
  ]);

  return { inline_keyboard: rows };
}

export function buildRadioKeyboard(config, { tab = 'live' } = {}) {
  const links = buildExternalLinks(config);
  const actionRow = [inlineButton('🔄 Обновить эфир', { callbackData: `radio:${tab}`, style: 'success' })];
  if (links.site) actionRow.push(inlineButton('🌐 Открыть сайт', { url: links.site }));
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
      actionRow,
      buildNavFooterRow({ includeBack: true }),
    ],
  };
}

export function buildProductKeyboard(config, { tab = 'status', projects = null } = {}) {
  const links = buildExternalLinks(config);
  const rows = [];
  const switcher = buildProjectSwitcherRow(projects || config.projects, config.id);
  if (switcher) rows.push(switcher);

  rows.push([
    inlineButton(tab === 'status' ? '● Студия' : 'Студия', {
      callbackData: 'product:status',
      style: tab === 'status' ? 'success' : null,
    }),
    inlineButton(tab === 'ab' ? '● A/B-тест' : 'A/B-тест', {
      callbackData: 'product:ab',
      style: tab === 'ab' ? 'primary' : null,
    }),
  ]);

  const actionRow = [
    inlineButton('🔄 Обновить', { callbackData: `product:${tab}`, style: 'success' }),
  ];
  if (links.site) actionRow.push(inlineButton('🌐 Открыть сайт', { url: links.site }));
  rows.push(actionRow);
  rows.push(buildNavFooterRow({ includeBack: true }));
  return { inline_keyboard: rows };
}

export function buildTrafficKeyboard(config, { period = '7d', tab = 'overview', projects = null, isOwner = false } = {}) {
  const links = buildExternalLinks(config);
  const periodPrefix = tab === 'overview' ? 'traffic' : `traffic:${tab}`;
  const hasCustomDims = Array.isArray(config.customDimensions) && config.customDimensions.length > 0;
  const rows = [];
  const switcher = buildProjectSwitcherRow(projects || config.projects, config.id);
  if (switcher) rows.push(switcher);

  rows.push([
    periodBtn('24ч', periodPrefix, '1d', period),
    periodBtn('7 дней', periodPrefix, '7d', period),
    periodBtn('30 дней', periodPrefix, '30d', period),
  ]);

  const tabRow1 = [
    inlineButton(tab === 'overview' ? '● Сводка' : 'Сводка', {
      callbackData: `traffic:${period}`,
      style: tab === 'overview' ? 'primary' : null,
    }),
  ];
  if (hasCustomDims) {
    const dimLabel = config.hasRadio ? 'Каналы/DSP' : 'Параметры GA4';
    tabRow1.push(
      inlineButton(tab === 'channels' ? `● ${dimLabel}` : dimLabel, {
        callbackData: `traffic:channels:${period}`,
        style: tab === 'channels' ? 'primary' : null,
      })
    );
  }
  rows.push(tabRow1);

  const tabRow2 = [
    inlineButton(tab === 'ga4' ? '● GA4 воронка' : 'GA4 воронка', {
      callbackData: `traffic:ga4:${period}`,
      style: tab === 'ga4' ? 'primary' : null,
    }),
  ];
  if (config.yandexMetrikaId || tab === 'metrika') {
    tabRow2.push(
      inlineButton(tab === 'metrika' ? '● Метрика' : 'Метрика', {
        callbackData: `traffic:metrika:${period}`,
        style: tab === 'metrika' ? 'primary' : null,
      })
    );
  }
  if (config.hasDirect || tab === 'direct') {
    tabRow2.push(
      inlineButton(tab === 'direct' ? '● Директ' : 'Директ', {
        callbackData: `traffic:direct:${period}`,
        style: tab === 'direct' ? 'primary' : null,
      })
    );
  }
  rows.push(tabRow2);

  if (tab === 'direct' && isOwner && config.hasDirect) {
    rows.push([
      inlineButton('🎛 Управление кампаниями', { callbackData: 'direct:manage', style: 'primary' }),
    ]);
  }

  const extRow = [];
  if (links.ga4) extRow.push(inlineButton('📊 GA4', { url: links.ga4 }));
  if (links.metrika) extRow.push(inlineButton('🟡 Метрика', { url: links.metrika }));
  if (links.direct) extRow.push(inlineButton('💰 Директ', { url: links.direct }));
  if (extRow.length > 0) rows.push(extRow);

  rows.push(buildNavFooterRow({ includeBack: true }));
  return { inline_keyboard: rows };
}

function campaignBtnBadge(c) {
  if (c.state === 'ON' && c.status === 'ACCEPTED') return '🟢';
  if (c.state === 'ON' && c.status === 'MODERATION') return '⏳';
  if (c.state === 'ON') return '🟡';
  if (c.status === 'DRAFT') return '📝';
  return '⏸';
}

export function buildDirectManageKeyboard(config, campaigns = []) {
  const rows = campaigns.slice(0, 10).map((c) => {
    const short = String(c.name || `#${c.id}`).slice(0, 34);
    return [inlineButton(`${campaignBtnBadge(c)} ${short}`, { callbackData: `direct:c:${c.id}` })];
  });
  rows.push([
    inlineButton('🔄 Обновить', { callbackData: 'direct:manage', style: 'success' }),
    inlineButton('💰 К отчёту', { callbackData: 'traffic:direct:7d' }),
  ]);
  rows.push(buildNavFooterRow({ includeBack: true }));
  return { inline_keyboard: rows };
}

export function buildDirectCampaignKeyboard(campaign) {
  const rows = [];
  const actions = [];
  if (campaign.state === 'ON') {
    actions.push(inlineButton('⏸ На паузу', { callbackData: `dm:p:${campaign.id}:s`, style: 'danger' }));
  } else if (campaign.status === 'DRAFT') {
    actions.push(inlineButton('📤 На модерацию', { callbackData: `dm:p:${campaign.id}:m`, style: 'primary' }));
  } else {
    actions.push(inlineButton('▶️ Запустить', { callbackData: `dm:p:${campaign.id}:r`, style: 'success' }));
  }
  if (campaign.budgetPlacement && campaign.budgetStrategyKey) {
    actions.push(inlineButton('💵 Бюджет/нед', { callbackData: `dm:b:${campaign.id}` }));
  }
  rows.push(actions);
  rows.push([
    inlineButton('🔎 Поисковые запросы', { callbackData: `direct:sq:${campaign.id}`, style: 'primary' }),
  ]);
  rows.push([
    inlineButton('🔄 Обновить', { callbackData: `direct:c:${campaign.id}`, style: 'success' }),
    inlineButton('← К кампаниям', { callbackData: 'direct:manage' }),
  ]);
  rows.push(buildNavFooterRow({ includeBack: false }));
  return { inline_keyboard: rows };
}

export function buildDirectSearchQueriesKeyboard(campaignId) {
  return {
    inline_keyboard: [
      [
        inlineButton('🔄 Обновить', { callbackData: `direct:sq:${campaignId}:refresh`, style: 'success' }),
        inlineButton('← К кампании', { callbackData: `direct:c:${campaignId}` }),
      ],
      buildNavFooterRow({ includeBack: false }),
    ],
  };
}

const WEEKLY_BUDGET_PRESETS = [1000, 1500, 2500, 5000, 10000];

export function buildDirectBudgetKeyboard(campaign) {
  const cur = Number(campaign.weeklyBudgetRub || 0);
  const presets = WEEKLY_BUDGET_PRESETS.map((amount) =>
    inlineButton(amount === cur ? `● ${amount} ₽` : `${amount} ₽`, {
      callbackData: `dm:sb:${campaign.id}:${amount}`,
      style: amount === cur ? 'primary' : null,
    })
  );
  return {
    inline_keyboard: [
      presets.slice(0, 3),
      presets.slice(3),
      [inlineButton('← Отмена', { callbackData: `direct:c:${campaign.id}` })],
    ],
  };
}

export function buildDirectConfirmKeyboard(nonce, campaignId, danger = true) {
  return {
    inline_keyboard: [
      [
        inlineButton('✅ Подтвердить', {
          callbackData: `dm:ok:${nonce}`,
          style: danger ? 'danger' : 'success',
        }),
        inlineButton('Отмена', { callbackData: `direct:c:${campaignId}` }),
      ],
    ],
  };
}

export function buildNewUserAlertKeyboard(project = null) {
  const row = [];
  if (project?.hasProduct) {
    row.push(inlineButton('🎛 Открыть студию', { callbackData: 'product:status', style: 'primary' }));
  }
  row.push(inlineButton('✖ Скрыть', { callbackData: 'msg:hide' }));
  return { inline_keyboard: [row] };
}

export function buildSeoKeyboard(config, { tab = 'overview', snapshotText = '', projects = null } = {}) {
  const links = buildExternalLinks(config);
  const rows = [];
  const switcher = buildProjectSwitcherRow(projects || config.projects, config.id);
  if (switcher) rows.push(switcher);

  rows.push([
    inlineButton(tab === 'overview' ? '● Обзор SEO' : 'Обзор SEO', {
      callbackData: 'seo:overview',
      style: tab === 'overview' ? 'primary' : null,
    }),
    inlineButton(tab === 'audit' ? '● Техаудит' : 'Техаудит', {
      callbackData: 'seo:audit',
      style: tab === 'audit' ? 'primary' : null,
    }),
  ]);

  const searchTabs = [
    inlineButton(tab === 'gsc' ? '● Google Search' : 'Google Search', {
      callbackData: 'seo:gsc',
      style: tab === 'gsc' ? 'primary' : null,
    }),
  ];
  if (config.yandexWebmasterHost || config.bingApiKey || tab === 'search_engines') {
    searchTabs.push(
      inlineButton(tab === 'search_engines' ? '● Яндекс + Bing' : 'Яндекс + Bing', {
        callbackData: 'seo:search_engines',
        style: tab === 'search_engines' ? 'primary' : null,
      })
    );
  }
  rows.push(searchTabs);

  if (getIndexNowPayload(config)) {
    rows.push([
      inlineButton('🚀 Отправить в IndexNow', {
        callbackData: 'seo:indexnow',
        style: 'success',
      }),
    ]);
  }

  const extRow = [];
  if (links.gsc) extRow.push(inlineButton('GSC', { url: links.gsc }));
  if (links.webmaster) extRow.push(inlineButton('Я.Вебмастер', { url: links.webmaster }));
  if (links.bing) extRow.push(inlineButton('Bing', { url: links.bing }));
  if (extRow.length > 0) rows.push(extRow);

  const copyBtn = copyTextButton('📋 Скопировать SEO-резюме', snapshotText);
  if (copyBtn) {
    rows.push([copyBtn]);
  }

  rows.push(buildNavFooterRow({ includeBack: true }));
  return { inline_keyboard: rows };
}

export function buildUxKeyboard(config, { tab = 'clarity', projects = null } = {}) {
  const links = buildExternalLinks(config);
  const rows = [];
  const switcher = buildProjectSwitcherRow(projects || config.projects, config.id);
  if (switcher) rows.push(switcher);

  rows.push([
    inlineButton(tab === 'clarity' ? '● Clarity UX' : 'Clarity UX', {
      callbackData: 'ux:clarity',
      style: tab === 'clarity' ? 'primary' : null,
    }),
    inlineButton(tab === 'speed' ? '● PageSpeed' : 'PageSpeed', {
      callbackData: 'ux:speed',
      style: tab === 'speed' ? 'primary' : null,
    }),
  ]);

  const actionRow = [
    inlineButton('🔄 Перемерить', {
      callbackData: tab === 'clarity' ? 'ux:clarity' : 'ux:speed:refresh',
      style: 'success',
    }),
  ];
  if (links.clarity) actionRow.push(inlineButton('🎯 Открыть Clarity', { url: links.clarity }));
  rows.push(actionRow);

  rows.push(buildNavFooterRow({ includeBack: true }));
  return { inline_keyboard: rows };
}

export function buildSettingsKeyboard(settings, { projects = null, activeProjectId = '' } = {}) {
  const digestOn = Boolean(settings.digest_enabled);
  const weeklyOn = Boolean(settings.weekly_enabled);
  const alertsOn = Boolean(settings.alerts_enabled);
  const isLiveTone = settings.tone !== 'business';
  const hour = Number(settings.digest_hour_msk ?? 9);
  const rows = [];

  const switcher = buildProjectSwitcherRow(projects, activeProjectId);
  if (switcher) rows.push(switcher);

  rows.push(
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
    buildNavFooterRow({ includeBack: true })
  );

  return { inline_keyboard: rows };
}

export function buildSourcesKeyboard(config, { projects = null } = {}) {
  const links = buildExternalLinks(config);
  const idParts = [
    config.ga4PropertyId ? `GA4:${config.ga4PropertyId}` : null,
    config.gaMeasurementId ? `Tag:${config.gaMeasurementId}` : null,
    config.gtmId ? `GTM:${config.gtmId}` : null,
    config.yandexMetrikaId ? `YM:${config.yandexMetrikaId}` : null,
    config.clarityProjectId ? `Clarity:${config.clarityProjectId}` : null,
  ].filter(Boolean);

  const rows = [];
  const switcher = buildProjectSwitcherRow(projects || config.projects, config.id);
  if (switcher) rows.push(switcher);

  const row1 = [];
  if (links.ga4) row1.push(inlineButton('GA4', { url: links.ga4 }));
  if (links.gsc) row1.push(inlineButton('GSC', { url: links.gsc }));
  if (links.metrika) row1.push(inlineButton('Метрика', { url: links.metrika }));
  if (row1.length > 0) rows.push(row1);

  const row2 = [];
  if (links.webmaster) row2.push(inlineButton('Я.Вебмастер', { url: links.webmaster }));
  if (links.direct) row2.push(inlineButton('Я.Директ', { url: links.direct }));
  if (links.clarity) row2.push(inlineButton('Clarity', { url: links.clarity }));
  if (links.bing) row2.push(inlineButton('Bing', { url: links.bing }));
  if (row2.length > 0) rows.push(row2);

  const copyIds = copyTextButton('📋 Скопировать ID счётчиков', idParts.join(' | '));
  if (copyIds) rows.push([copyIds]);
  rows.push(buildNavFooterRow({ includeBack: true }));
  return { inline_keyboard: rows };
}

export function buildProjectsKeyboard(projects, activeProjectId) {
  const rows = (projects || []).map((project) => {
    const active = project.id === activeProjectId;
    const prefix = project.icon ? `${project.icon} ` : '';
    const host = project.siteUrl ? new URL(project.siteUrl).hostname : '';
    return [
      inlineButton(
        `${active ? '● ' : ''}${prefix}${project.name}${host ? ` (${host})` : ''}`,
        {
          callbackData: `project:set:${project.id}`,
          style: active ? 'primary' : null,
        }
      ),
    ];
  });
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

export function buildWatchdogAlertKeyboard(project = null) {
  const row1 = [inlineButton('🔄 Перепроверить', { callbackData: 'seo:audit', style: 'primary' })];
  if (!project || project.hasRadio) {
    row1.push(inlineButton('📻 Проверить эфир', { callbackData: 'radio:live', style: 'success' }));
  } else if (project.hasProduct) {
    row1.push(inlineButton('🎛 Проверить студию', { callbackData: 'product:status', style: 'success' }));
  }
  return {
    inline_keyboard: [
      row1,
      [
        inlineButton('🏠 Главное меню', { callbackData: 'menu:home' }),
        inlineButton('✖ Скрыть', { callbackData: 'msg:hide' }),
      ],
    ],
  };
}

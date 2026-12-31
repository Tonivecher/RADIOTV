import { escapeHtml, makeCopyableSnapshot } from './telegram.mjs';
import { finiteNumber } from './reliability.mjs';
import { getIndexNowPayload } from './collectors/indexnow.mjs';
import { isGoogleAuthConfigured } from './collectors/google.mjs';
import {
  RADIO_DEFAULT_FUNNEL_EVENTS,
  RADIO_DEFAULT_CUSTOM_DIMENSIONS,
  RADIO_DEFAULT_FUNNEL_CONVERSION,
} from './config.mjs';

const PERIOD_LABELS = {
  '1d': 'за вчера',
  '7d': 'за 7 дней',
  '28d': 'за 28 дней',
  '30d': 'за 30 дней',
};

const REACTION_LABELS = {
  fire: '🔥 Огонь',
  bass: '🔊 Бас',
  subbass: '🔊 Саббас',
  acid: '🧪 Эйсид',
  groove: '🌀 Грув',
  hypnotic: '✨ Гипноз',
  goosebumps: '⚡ Мурашки',
  heart: '❤️ В сердце',
  love: '❤️ В сердце',
};

function projectTitle(project) {
  return project?.name || 'Проект';
}

function projectHost(project) {
  if (!project?.siteUrl) return '';
  try {
    return new URL(project.siteUrl).hostname;
  } catch {
    return project.siteUrl;
  }
}

export function formatNumber(val) {
  const num = finiteNumber(val, null);
  if (num === null) return '—';
  return Math.round(num).toLocaleString('ru-RU').replace(/\u00A0/g, ' ');
}

export function formatPercent(val, alreadyHundred = false) {
  const num = finiteNumber(val, null);
  if (num === null) return '—';
  const pct = alreadyHundred ? num : num * 100;
  if (!Number.isFinite(pct)) return '—';
  return `${pct.toFixed(pct >= 10 ? 0 : 1)}%`;
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(finiteNumber(seconds)));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m === 0) return `${s} сек`;
  return `${m} мин ${String(s).padStart(2, '0')} сек`;
}

const moscowTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatMskTime(ms = Date.now()) {
  const date = new Date(ms);
  return ms === null || !Number.isFinite(date.getTime()) ? '—' : moscowTime.format(date);
}

function formatDecimal(value, digits) {
  return finiteNumber(value, null)?.toFixed(digits) ?? '—';
}

function progressBar(score, width = 10) {
  const safe = Math.max(0, Math.min(100, Number(score) || 0));
  const filled = Math.round((safe / 100) * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

function scoreBadge(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return '⚪';
  if (n >= 90) return '🟢';
  if (n >= 70) return '🟡';
  return '🔴';
}

function statusBadge(status) {
  if (status === 'ok') return '🟢';
  if (status === 'warn' || status === 'partial') return '🟡';
  if (status === 'not_configured') return '⚪';
  return '🔴';
}

function isLive(tone) {
  return tone !== 'business';
}

function formatSourceUnavailable(sourceName, data) {
  if (!data || data.status === 'not_configured') {
    return `⚪ <b>${escapeHtml(sourceName)}:</b> не подключён (${escapeHtml(
      data?.reason || 'не задан ключ'
    )})`;
  }
  return `🟠 <b>${escapeHtml(sourceName)}:</b> ошибка ответа (${escapeHtml(
    data?.reason || 'нет ответа'
  )})`;
}

function buildRecommendations({ project, seo, radio, product, direct, ga4, metrika, clarity, psi, tone }) {
  const tips = [];

  if (radio && radio.status === 'error' && (!project || project.hasRadio)) {
    tips.push(
      isLive(tone)
        ? 'Радио-сервер сейчас не отвечает по локальному API. Срочно проверь сервис на сервере.'
        : 'Локальный API радио недоступен. Требуется проверка состояния сервиса.'
    );
  }

  if (product && project?.hasProduct) {
    if (product.status === 'error') {
      tips.push(
        isLive(tone)
          ? 'Локальный API студии не отвечает. Проверь systemd-юнит на сервере.'
          : 'Локальный API продукта недоступен. Требуется проверка состояния сервиса.'
      );
    } else if (product.workerAlive === false) {
      tips.push(
        isLive(tone)
          ? 'Воркер обработки сейчас мёртв (worker_alive=false). Задачи не поедут, проверь воркер.'
          : 'Воркер обработки неактивен (worker_alive=false). Требуется перезапуск.'
      );
    } else if (product.accessControlMode === 'approval_only' && direct?.campaigns?.some((c) => c.state === 'ON')) {
      tips.push('Внимание: реклама в Директе активна, но на сайте включён режим approval_only.');
    }
    if (product.abTest?.status === 'ok' && product.abTest.srm?.warning) {
      tips.push(`Перекос сплита A/B (SRM, chi2=${product.abTest.srm.chiSquare}) — проверь распределение трафика.`);
    }
  }

  if (direct?.status === 'ok' && direct.account?.available && project?.yandexDirectLowBalanceRub > 0 &&
      direct.account.balance < project.yandexDirectLowBalanceRub) {
    tips.push(
      `Низкий баланс Яндекс Директа: ${formatNumber(direct.account.balance)} ${direct.account.currency} (порог ${formatNumber(project.yandexDirectLowBalanceRub)}).`
    );
  }
  if (direct?.status === 'ok' && Array.isArray(direct.campaigns)) {
    const modCampaigns = direct.campaigns.filter((c) => c.state === 'ON' && c.status === 'MODERATION');
    for (const c of modCampaigns.slice(0, 2)) {
      const clar = c.statusClarification ? `: ${c.statusClarification}` : '';
      tips.push(`В Директе включена кампания #${c.id} в статусе MODERATION${clar}. Проверь объявления перед показом.`);
    }
  }

  if (seo?.status === 'ok') {
    const failed = (seo.checks || []).filter((c) => c.status === 'fail');
    for (const item of failed.slice(0, 2)) {
      tips.push(`Починить SEO-проверку "${item.label}": ${item.detail}.`);
    }
    if (seo.tls?.daysRemaining !== null && seo.tls?.daysRemaining < 21) {
      tips.push(`SSL-сертификат истекает через ${seo.tls.daysRemaining} дн. Проверь автопродление.`);
    }
  }

  const conversion = project?.funnelConversion !== undefined
    ? project.funnelConversion
    : (project ? null : RADIO_DEFAULT_FUNNEL_CONVERSION);
  if (ga4?.status === 'ok' && conversion?.from && conversion?.to) {
    const fromCount = Number(ga4.funnel?.[conversion.from] || 0);
    const toCount = Number(ga4.funnel?.[conversion.to] || 0);
    const minFrom = Number(conversion.minFrom ?? 10);
    const minRate = Number(conversion.minRate ?? 0.5);
    if (fromCount >= minFrom && toCount / fromCount < minRate) {
      tips.push(
        isLive(tone)
          ? `Конверсия "${conversion.label || `${conversion.from} -> ${conversion.to}`}" ниже ${Math.round(minRate * 100)}%. Проверь первый экран и шаг воронки.`
          : `Конверсия "${conversion.label || `${conversion.from} -> ${conversion.to}`}" ниже целевого порога ${Math.round(minRate * 100)}%.`
      );
    }
  }

  if (metrika?.status === 'ok' && metrika.summary.bounceRate > 45) {
    const sources = Array.isArray(metrika.sources) ? metrika.sources : [];
    const adSrc = sources.find((s) => s.id === 'ad' || /\b(ad traffic|реклам)/i.test(s.name || ''));
    const directSrc = sources.find((s) => s.id === 'direct' || /\b(direct traffic|прям)/i.test(s.name || ''));
    if (adSrc && adSrc.visits >= 5 && adSrc.bounceRate !== null && adSrc.bounceRate <= 35 &&
        directSrc && directSrc.bounceRate !== null && directSrc.bounceRate > 45) {
      tips.push(
        `Общие отказы в Метрике ${formatPercent(metrika.summary.bounceRate, true)} завышены прямыми заходами (Direct: ${formatPercent(directSrc.bounceRate, true)}), с рекламы всё ровно (Ad: ${formatPercent(adSrc.bounceRate, true)}).`
      );
    } else if (adSrc && adSrc.visits >= 5 && adSrc.bounceRate !== null && adSrc.bounceRate > 45) {
      tips.push(
        `Высокие отказы с рекламы в Метрике (${formatPercent(adSrc.bounceRate, true)}) — проверь посадочные и записи Clarity.`
      );
    } else {
      tips.push(
        `Отказы в Метрике ${formatPercent(metrika.summary.bounceRate, true)} — стоит посмотреть записи сессий в Clarity.`
      );
    }
  }

  if (clarity?.status === 'ok') {
    const rage = Number(clarity.frustration?.rageClicks || 0);
    const dead = Number(clarity.frustration?.deadClicks || 0);
    if (rage > 5 || dead > 10) {
      tips.push(
        `В Clarity есть клики раздражения (${rage}) или мёртвые клики (${dead}) — проверь интерактивные элементы интерфейса.`
      );
    }
  }

  if (psi?.status === 'ok' && psi.mobile?.status === 'ok') {
    const perf = psi.mobile.scores?.performance;
    if (typeof perf === 'number' && perf < 75) {
      const topOpp = psi.mobile.opportunities?.[0]?.title;
      tips.push(
        `Мобильный PageSpeed сейчас ${perf}/100${topOpp ? ` (главный резерв: "${topOpp}")` : ''}.`
      );
    }
  }

  if (tips.length === 0) {
    tips.push(
      isLive(tone)
        ? 'Критичных просадок нет — всё дышит ровно.'
        : 'Критических отклонений не зафиксировано. Ресурс работает в штатном режиме.'
    );
  }

  return tips.slice(0, 4);
}

export function renderWelcome({ tone = 'live', firstName = '', botHandle = 'SEOBRAT', project = null, projects = [] }) {
  const greet = firstName ? `, ${escapeHtml(firstName)}` : '';
  const handle = escapeHtml(botHandle);
  const projectList = projects.length > 1
    ? projects.map((p) => `<b>${escapeHtml(p.name)}</b> (<code>${escapeHtml(projectHost(p))}</code>)`).join(', ')
    : `<b>${escapeHtml(projectTitle(project))}</b>${project?.siteUrl ? ` (<code>${escapeHtml(projectHost(project))}</code>)` : ''}`;

  if (isLive(tone)) {
    return [
      `<b>${handle} на связи${greet}</b> 🎛`,
      '',
      `Это твой пульт аналитики и SEO: ${projectList}.`,
      'Здесь в одном месте: GA4, Google Search Console, Яндекс Метрика/Вебмастер, Clarity, PageSpeed, техаудит и круглосуточный сторож сайтов.',
      '',
      '<blockquote>Жми любую кнопку внизу — всё тянется с живых источников без выдуманных цифр.</blockquote>',
    ].join('\n');
  }

  return [
    `<b>${handle} · Центр аналитики и SEO</b>`,
    '',
    `Подключённые проекты: ${projectList}.`,
    'Бот собирает оперативные данные по посещаемости, поисковой видимости, скорости, техаудиту и доступности сайтов.',
    '',
    '<blockquote>Выберите раздел на нижней панели, чтобы открыть актуальный отчёт.</blockquote>',
  ].join('\n');
}

export function renderProjectsReport({ projects = [], activeProjectId = '' }) {
  const lines = [
    '<b>🔀 Проекты под контролем</b>',
    '',
  ];
  for (const p of projects) {
    const activeMark = p.id === activeProjectId ? '● ' : '○ ';
    const icon = p.icon ? `${p.icon} ` : '';
    const sources = [
      p.ga4PropertyId ? `GA4 ${p.ga4PropertyId}` : null,
      p.gaMeasurementId ? p.gaMeasurementId : null,
      p.gscSiteUrl ? 'GSC' : null,
      p.yandexMetrikaId ? 'Метрика' : null,
      p.hasDirect ? 'Директ' : null,
      p.clarityProjectId ? 'Clarity' : null,
      p.hasRadio ? 'Радио API' : null,
      p.hasProduct ? 'Студия API' : null,
    ].filter(Boolean);
    lines.push(
      `${activeMark}${icon}<b>${escapeHtml(p.name)}</b> — <code>${escapeHtml(projectHost(p))}</code>`
    );
    if (sources.length > 0) {
      lines.push(`   <i>${escapeHtml(sources.join(' · '))}</i>`);
    }
  }
  lines.push('');
  lines.push('<blockquote>Выбери проект кнопкой ниже — все экраны сразу переключатся на него.</blockquote>');
  return lines.join('\n');
}

export function renderSummaryReport({
  project = null,
  period = '7d',
  tone = 'live',
  radio,
  product,
  direct,
  seo,
  ga4,
  ga4Realtime,
  metrika,
  gsc,
  yandexWm,
}) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const name = projectTitle(project);
  const host = projectHost(project);
  const showRadio = project ? Boolean(project.hasRadio) : Boolean(radio && radio.status !== 'not_configured');
  const showProduct = project ? Boolean(project.hasProduct) : Boolean(product && product.status !== 'not_configured');
  const showDirect = project ? Boolean(project.hasDirect) : Boolean(direct && direct.status !== 'not_configured');
  const showMetrika = project ? Boolean(project.yandexMetrikaId || project.yandexOauthToken) : true;
  const showYandexWm = project ? Boolean(project.yandexWebmasterHost || project.yandexOauthToken) : true;

  const lines = [
    `<b>📊 Главная сводка · ${escapeHtml(name)}</b>`,
    `<i>${host ? `${escapeHtml(host)} · ` : ''}Период: ${periodLabel} · ${formatMskTime()} МСК</i>`,
    '',
  ];

  // 1. Live radio block (only for radio projects)
  if (showRadio) {
    if (radio?.status === 'ok') {
      const chLines = (radio.channels || [])
        .map((c) => `${escapeHtml(c.name)}: <b>${formatNumber(c.listenersCount)}</b> (${escapeHtml(c.shortCode || c.code || '—')})`)
        .join(' · ');
      lines.push(
        `<b>📻 Эфир сейчас:</b> 🟢 онлайн · слушателей: <b>${formatNumber(radio.totalListeners)}</b> · сетов: <b>${formatNumber(radio.setsTotal)}</b>`
      );
      if (chLines) lines.push(`   ${chLines}`);
      if (radio.db?.status === 'ok') {
        lines.push(
          `   Чат 24ч: <b>${formatNumber(radio.db.chat.last24h)}</b> · Моменты 24ч: <b>${formatNumber(radio.db.moments.last24h)}</b> · Участников: <b>${formatNumber(radio.db.users.total)}</b>`
        );
      }
    } else {
      lines.push(`<b>📻 Эфир сейчас:</b> 🔴 API радио недоступен (${escapeHtml(radio?.api?.error || 'нет ответа')})`);
    }
    lines.push('');
  }

  // 1b. Live product studio block (for product web apps)
  if (showProduct) {
    if (product?.status === 'ok') {
      const workerBadge = product.workerAlive ? '🟢 воркер ок' : '🔴 воркер стоит';
      const pauseNote = product.queuePaused ? ' · ⏸ пауза' : '';
      lines.push(
        `<b>🎛 Студия сейчас:</b> ${workerBadge}${pauseNote} · очередь: <b>${formatNumber(product.queuedCount)}</b> / в работе: <b>${formatNumber(product.runningCount)}</b>`
      );
      const providersNote = product.activeProviders?.length > 0
        ? product.activeProviders.join(', ')
        : (product.paymentProviderMode || '—');
      const toolsNote = product.toolsCount !== null && product.toolsCount !== undefined
        ? ` · Инструменты: <b>${formatNumber(product.toolsCount)}</b>`
        : '';
      lines.push(
        `   Доступ: <code>${escapeHtml(product.accessControlMode || '—')}</code> · Оплата: <code>${escapeHtml(providersNote)}</code>${toolsNote}`
      );
      if (product.db?.status === 'ok') {
        lines.push(
          `   24ч: задач <b>${formatNumber(product.db.jobs.last24h)}</b> · оплат <b>${formatNumber(product.db.payments.paid24h)}</b> (<b>${formatNumber(product.db.payments.revenue24hRub)} ₽</b>) · юзеров: <b>${formatNumber(product.db.users.total)}</b>`
        );
      }
      if (product.abTest?.status === 'ok') {
        const a = product.abTest.variants.A;
        const b = product.abTest.variants.B;
        lines.push(
          `   A/B <code>${escapeHtml(product.abTest.experimentId)}</code> (${product.abTest.enabled ? 'ВКЛ' : 'ВЫКЛ'}): A <b>${formatNumber(a.users)}</b>u/${formatNumber(a.paidCount)}опл · B <b>${formatNumber(b.users)}</b>u/${formatNumber(b.paidCount)}опл`
        );
      }
    } else {
      lines.push(`<b>🎛 Студия сейчас:</b> 🔴 API недоступен (${escapeHtml(product?.api?.error || 'нет ответа')})`);
    }
    lines.push('');
  }

  // 2. SEO technical score
  if (seo?.status === 'ok') {
    lines.push(
      `<b>🛡 Технический SEO:</b> ${scoreBadge(seo.score)} <b>${seo.score}/100</b> <code>[${progressBar(seo.score)}]</code>`
    );
    lines.push(
      `   Ответ сайта: <b>${seo.ttfbMs} мс</b> · Проверки: 🟢 ${seo.counts.ok} · 🟡 ${seo.counts.warn} · 🔴 ${seo.counts.fail}`
    );
    if (seo.tls?.daysRemaining !== null && seo.tls?.daysRemaining !== undefined) {
      lines.push(`   SSL: ${statusBadge(seo.tls.status)} ${escapeHtml(seo.tls.detail)}`);
    }
  } else {
    lines.push('<b>🛡 Технический SEO:</b> 🔴 не удалось проверить сайт');
  }
  lines.push('');

  // 3. Traffic snapshot (GA4 + optional Metrika)
  lines.push(`<b>📈 Трафик (${periodLabel}):</b>`);
  if (ga4?.status === 'ok') {
    const rt = ga4Realtime?.status === 'ok' ? ` · онлайн 30м: <b>${formatNumber(ga4Realtime.activeUsers30m)}</b>` : '';
    const goalKey = project?.funnelConversion?.to || (showRadio ? 'radio_play' : null);
    const goalLabel = goalKey === 'radio_play' ? 'Play' : goalKey;
    const goalPart = goalKey && ga4.funnel && Object.prototype.hasOwnProperty.call(ga4.funnel, goalKey)
      ? ` · ${escapeHtml(goalLabel)}: <b>${formatNumber(ga4.funnel[goalKey])}</b>`
      : '';
    lines.push(
      `   • <b>GA4:</b> <b>${formatNumber(ga4.summary.activeUsers)}</b> юзеров · <b>${formatNumber(ga4.summary.sessions)}</b> сессий · вовлечение <b>${formatPercent(ga4.summary.engagementRate)}</b>${goalPart}${rt}`
    );
  } else {
    lines.push(`   • ${formatSourceUnavailable('GA4', ga4)}`);
  }

  if (showMetrika) {
    if (metrika?.status === 'ok') {
      lines.push(
        `   • <b>Яндекс Метрика:</b> <b>${formatNumber(metrika.summary.visits)}</b> визитов · <b>${formatNumber(metrika.summary.users)}</b> юзеров · отказы <b>${formatPercent(metrika.summary.bounceRate, true)}</b> · ср. время <b>${formatDuration(metrika.summary.avgDurationSec)}</b>`
      );
    } else {
      lines.push(`   • ${formatSourceUnavailable('Яндекс Метрика', metrika)}`);
    }
  }

  if (showDirect) {
    if (direct?.status === 'ok') {
      const bal = direct.account?.available
        ? `баланс <b>${formatNumber(direct.account.balance)} ${escapeHtml(direct.account.currency)}</b> · `
        : '';
      const activeCount = (direct.campaigns || []).filter((c) => c.state === 'ON' && c.status === 'ACCEPTED').length;
      const modCount = (direct.campaigns || []).filter((c) => c.state === 'ON' && c.status === 'MODERATION').length;
      const totalCamps = (direct.campaigns || []).length;
      const modPart = modCount > 0 ? ` · на модерации <b>${modCount}</b>` : '';
      lines.push(
        `   • <b>Яндекс Директ:</b> ${bal}кампаний активных <b>${activeCount}/${totalCamps}</b>${modPart} · расход <b>${formatNumber(direct.totals.cost)} ₽</b> · кликов <b>${formatNumber(direct.totals.clicks)}</b> · конв. <b>${formatNumber(direct.totals.conversions)}</b>`
      );
    } else {
      lines.push(`   • ${formatSourceUnavailable('Яндекс Директ', direct)}`);
    }
  }
  lines.push('');

  // 4. Search visibility snapshot
  lines.push('<b>🔍 Поиск:</b>');
  if (gsc?.status === 'ok') {
    lines.push(
      `   • <b>Google (28д):</b> <b>${formatNumber(gsc.totals.clicks)}</b> кликов · <b>${formatNumber(gsc.totals.impressions)}</b> показов · CTR <b>${formatPercent(gsc.totals.ctr)}</b> · ср. поз. <b>${formatDecimal(gsc.totals.position, 1)}</b>`
    );
  } else {
    lines.push(`   • ${formatSourceUnavailable('Google Search Console', gsc)}`);
  }

  if (showYandexWm) {
    if (yandexWm?.status === 'ok') {
      if (yandexWm.notLoadedYet) {
        lines.push(
          `   • <b>Яндекс Вебмастер:</b> ${yandexWm.verified ? '🟢 права подтверждены' : '🟡 ждёт подтверждения'} (данные индекса ещё загружаются)`
        );
      } else if (yandexWm.limitedScope) {
        lines.push(
          `   • <b>Яндекс Вебмастер:</b> ${yandexWm.verified ? '🟢 права подтверждены' : '🟡 ждёт подтверждения'} (базовый API-доступ)`
        );
      } else {
        lines.push(
          `   • <b>Яндекс Вебмастер:</b> ИКС <b>${formatNumber(yandexWm.sqi)}</b> · в поиске <b>${formatNumber(yandexWm.searchablePages)}</b> стр. · проблем <b>${formatNumber(yandexWm.activeProblems?.length || 0)}</b>`
        );
      }
    } else {
      lines.push(`   • ${formatSourceUnavailable('Яндекс Вебмастер', yandexWm)}`);
    }
  }

  // 5. Actionable recommendations
  const tips = buildRecommendations({ project, seo, radio, product, direct, ga4, metrika, tone });
  lines.push('');
  lines.push(`<b>${isLive(tone) ? '💡 Что делать дальше:' : '💡 Рекомендации:'}</b>`);
  lines.push(`<blockquote>${tips.map((t) => `• ${escapeHtml(t)}`).join('\n')}</blockquote>`);

  const snapshotParts = [
    `${project?.shortName || name} (${period})`,
    `SEO:${seo?.score ?? '?'}`,
  ];
  if (showRadio) snapshotParts.push(`Live:${radio?.status === 'ok' ? radio.totalListeners : 'DOWN'}`);
  if (showProduct) snapshotParts.push(`Worker:${product?.status === 'ok' && product.workerAlive ? 'OK' : 'DOWN'}`);
  if (showDirect && direct?.status === 'ok' && direct.account?.available) {
    snapshotParts.push(`Direct:${Math.round(direct.account.balance)}RUB`);
  }
  if (ga4?.status === 'ok') snapshotParts.push(`GA4:${ga4.summary.activeUsers}u/${ga4.summary.sessions}s`);
  if (showMetrika && metrika?.status === 'ok') snapshotParts.push(`YM:${metrika.summary.visits}v`);
  if (gsc?.status === 'ok') snapshotParts.push(`GSC:${gsc.totals.clicks}c/${gsc.totals.impressions}i`);

  return {
    html: lines.join('\n'),
    snapshotText: makeCopyableSnapshot(snapshotParts.join(' | '), 256),
  };
}

export function renderRadioLiveReport({ project = null, radio, tone = 'live' }) {
  const lines = [
    `<b>📻 Живой эфир · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>Срез на ${formatMskTime()} МСК</i>`,
    '',
  ];

  if (radio?.status === 'not_configured') {
    lines.push(formatSourceUnavailable('Радио API', radio));
    return lines.join('\n');
  }

  if (!radio || radio.status !== 'ok') {
    lines.push(`🔴 <b>Локальный сервер радио не отвечает.</b>`);
    lines.push(`Причина: <code>${escapeHtml(radio?.api?.error || 'нет соединения')}</code>`);
    return lines.join('\n');
  }

  lines.push(
    `🟢 Сервер в норме (<code>${radio.api.ttfbMs} мс</code>) · Слушателей сейчас: <b>${formatNumber(radio.totalListeners)}</b> · Сетов в базе: <b>${formatNumber(radio.setsTotal)}</b>`
  );
  lines.push('');

  lines.push(radio.channelsAvailable === false ? 'Список каналов недоступен.' : '<b>Каналы прямо сейчас:</b>');
  for (const ch of radio.channels || []) {
    const pct = Math.round(Math.max(0, Math.min(1, finiteNumber(ch.progress))) * 100);
    lines.push(
      `• <b>${escapeHtml(ch.name)}</b> — слушателей: <b>${formatNumber(ch.listenersCount)}</b>`
    );
    lines.push(
      `  Сет: <code>${escapeHtml(ch.shortCode || ch.code || '—')}</code> (${escapeHtml(ch.positionFormatted || '00:00')} / ${escapeHtml(ch.durationFormatted || '00:00')} · ${pct}%)`
    );
    if (ch.nextShortCode) {
      lines.push(`  Дальше: <code>${escapeHtml(ch.nextShortCode)}</code>`);
    }
  }

  if (radio.db?.status === 'ok') {
    const u = radio.db.users;
    lines.push('');
    lines.push('<b>Аудитория в базе радио:</b>');
    lines.push(
      `• Всего профилей: <b>${formatNumber(u.total)}</b> (позывные: <b>${formatNumber(u.callsigns)}</b> · гости: <b>${formatNumber(u.guests)}</b>)`
    );
    lines.push(
      `• Активны за 24ч: <b>${formatNumber(u.active24h)}</b> · за 7д: <b>${formatNumber(u.active7d)}</b>`
    );
    lines.push(
      `• Чат: <b>${formatNumber(radio.db.chat.last24h)}</b> за 24ч / <b>${formatNumber(radio.db.chat.total)}</b> всего`
    );
    lines.push(
      `• Моменты на волне: <b>${formatNumber(radio.db.moments.last24h)}</b> за 24ч / <b>${formatNumber(radio.db.moments.total)}</b> всего`
    );
  } else if (radio.db) {
    lines.push('');
    lines.push(formatSourceUnavailable('SQLite радио', radio.db));
  }

  if (radio.api.mediaEdges && Array.isArray(radio.api.mediaEdges) && radio.api.mediaEdges.length > 0) {
    const edgeText = radio.api.mediaEdges
      .map((e) => `${e.healthy ? '🟢' : '🔴'} ${escapeHtml(e.id || e.name || 'edge')}`)
      .join(' · ');
    lines.push('');
    lines.push(`<b>Медиа-узлы:</b> ${edgeText}`);
  }

  lines.push('');
  lines.push(
    `<blockquote>${
      isLive(tone)
        ? 'Смотри вкладки "Чат" и "Моменты" ниже, чтобы видеть живую реакцию слушателей.'
        : 'Для анализа активности слушателей используйте вкладки "Чат" и "Моменты".'
    }</blockquote>`
  );

  return lines.join('\n');
}

export function renderRadioChatReport({ project = null, radio, tone = 'live' }) {
  const lines = [
    `<b>💬 Чат эфира · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>Срез на ${formatMskTime()} МСК</i>`,
    '',
  ];

  if (radio?.db?.status !== 'ok') {
    lines.push(formatSourceUnavailable('База чата', radio?.db));
    return lines.join('\n');
  }

  const chat = radio.db.chat;
  lines.push(
    `За 24ч: <b>${formatNumber(chat.last24h)}</b> · За 7д: <b>${formatNumber(chat.last7d)}</b> · Всего: <b>${formatNumber(chat.total)}</b>`
  );
  lines.push('');

  if (!chat.latest || chat.latest.length === 0) {
    lines.push(
      isLive(tone)
        ? 'Пока в чате тишина — реальных сообщений ещё нет.'
        : 'Сообщения пользователей в чате отсутствуют.'
    );
  } else {
    lines.push('<b>Последние 5 сообщений:</b>');
    for (const msg of chat.latest) {
      const time = formatMskTime(msg.created_at);
      const text = String(msg.text || '').slice(0, 140);
      lines.push(
        `• <b>${escapeHtml(msg.callsign)}</b> <i>(${time})</i> [${escapeHtml(msg.set_code || msg.channel_id)}]`
      );
      lines.push(`  "${escapeHtml(text)}"`);
    }
  }

  return lines.join('\n');
}

export function renderRadioMomentsReport({ project = null, radio, tone = 'live' }) {
  const lines = [
    `<b>✨ Отметки на волне · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>Срез на ${formatMskTime()} МСК</i>`,
    '',
  ];

  if (radio?.db?.status !== 'ok') {
    lines.push(formatSourceUnavailable('База моментов', radio?.db));
    return lines.join('\n');
  }

  const moments = radio.db.moments;
  lines.push(
    `За 24ч: <b>${formatNumber(moments.last24h)}</b> · За 7д: <b>${formatNumber(moments.last7d)}</b> · Всего: <b>${formatNumber(moments.total)}</b>`
  );

  if (moments.reactionsBreakdown?.length > 0) {
    lines.push('');
    lines.push('<b>Разбивка по реакциям:</b>');
    for (const r of moments.reactionsBreakdown) {
      const label = REACTION_LABELS[r.type] || r.type;
      lines.push(`• ${escapeHtml(label)}: <b>${formatNumber(r.count)}</b>`);
    }
  }

  lines.push('');
  if (!moments.topLiked || moments.topLiked.length === 0) {
    lines.push(
      isLive(tone)
        ? 'Отметок на волне пока нет — как только слушатели начнут ставить реакции, топ появится здесь.'
        : 'Отметки на волне пока не зафиксированы.'
    );
  } else {
    lines.push('<b>Топ моментов по лайкам:</b>');
    for (const m of moments.topLiked) {
      const label = REACTION_LABELS[m.reaction_type] || m.reaction_type;
      const comment = m.comment ? ` — "${escapeHtml(String(m.comment).slice(0, 90))}"` : '';
      lines.push(
        `• ${escapeHtml(label)} · <b>${escapeHtml(m.callsign)}</b> · <code>${escapeHtml(m.set_code)}</code> (${formatDuration(m.timestamp_sec)}) · ❤️ ${formatNumber(m.likes_count)}${comment}`
      );
    }
  }

  return lines.join('\n');
}

export function renderTrafficOverview({ project = null, period = '7d', tone = 'live', ga4, ga4Realtime, metrika }) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const showMetrika = project ? Boolean(project.yandexMetrikaId || project.yandexOauthToken) : true;
  const lines = [
    `<b>📈 Трафик и вовлечение · ${escapeHtml(projectTitle(project))} (${periodLabel})</b>`,
    `<i>${formatMskTime()} МСК</i>`,
    '',
  ];

  if (ga4?.status === 'ok') {
    const s = ga4.summary;
    lines.push('<b>Google Analytics 4:</b>');
    lines.push(
      `• Пользователи: <b>${formatNumber(s.activeUsers)}</b> · Сессии: <b>${formatNumber(s.sessions)}</b> · Просмотры: <b>${formatNumber(s.pageViews)}</b>`
    );
    lines.push(
      `• Вовлечение: <b>${formatPercent(s.engagementRate)}</b> (${formatNumber(s.engagedSessions)} вовлеч.) · Средняя сессия: <b>${formatDuration(s.avgSessionDurationSec)}</b>`
    );
    if (ga4Realtime?.status === 'ok') {
      lines.push(
        `• Онлайн за 30 мин: <b>${formatNumber(ga4Realtime.activeUsers30m)}</b> чел. (${formatNumber(ga4Realtime.eventCount30m)} событий)`
      );
    }
    if (ga4.channelGroups?.length > 0) {
      lines.push(
        `• Источники GA4: ${ga4.channelGroups
          .slice(0, 4)
          .map((c) => `${escapeHtml(c.channel)} (${formatNumber(c.sessions)})`)
          .join(', ')}`
      );
    }
  } else {
    lines.push(formatSourceUnavailable('GA4', ga4));
  }

  if (showMetrika) {
    lines.push('');
    if (metrika?.status === 'ok') {
      const m = metrika.summary;
      lines.push('<b>Яндекс Метрика:</b>');
      lines.push(
        `• Визиты: <b>${formatNumber(m.visits)}</b> · Посетители: <b>${formatNumber(m.users)}</b> · Глубина: <b>${formatDecimal(m.pageDepth, 2)}</b>`
      );
      lines.push(
        `• Отказы: <b>${formatPercent(m.bounceRate, true)}</b> · Средний визит: <b>${formatDuration(m.avgDurationSec)}</b>`
      );
      if (metrika.sources?.length > 0) {
        lines.push(
          `• Источники Метрики: ${metrika.sources
            .slice(0, 4)
            .map((s) => {
              const br = s.bounceRate !== null && s.bounceRate !== undefined ? `, отк. ${formatPercent(s.bounceRate, true)}` : '';
              return `${escapeHtml(s.name)} (${formatNumber(s.visits)}${br})`;
            })
            .join(', ')}`
        );
      }
    } else {
      lines.push(formatSourceUnavailable('Яндекс Метрика', metrika));
    }
  }

  lines.push('');
  lines.push(
    `<blockquote>${
      isLive(tone)
        ? 'Открой "GA4 воронка" и вкладку параметров, чтобы видеть реальные целевые действия пользователей.'
        : 'Для детального анализа целевых действий перейдите во вкладку "GA4 воронка".'
    }</blockquote>`
  );

  return lines.join('\n');
}

export function renderGa4FunnelReport({ project = null, period = '7d', tone = 'live', ga4 }) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const lines = [
    `<b>🎛 Воронка событий GA4 · ${escapeHtml(projectTitle(project))} (${periodLabel})</b>`,
    '',
  ];

  if (ga4?.status !== 'ok') {
    lines.push(formatSourceUnavailable('GA4', ga4));
    return lines.join('\n');
  }

  const funnel = ga4.funnel || {};
  const eventList = Array.isArray(project?.funnelEvents) && project.funnelEvents.length > 0
    ? project.funnelEvents
    : RADIO_DEFAULT_FUNNEL_EVENTS;

  for (const ev of eventList) {
    lines.push(`• ${escapeHtml(ev.label)}: <b>${formatNumber(funnel[ev.key])}</b>`);
  }

  const conversion = project?.funnelConversion !== undefined
    ? project.funnelConversion
    : RADIO_DEFAULT_FUNNEL_CONVERSION;
  if (conversion?.from && conversion?.to) {
    const fromCount = finiteNumber(funnel[conversion.from], null);
    const toCount = finiteNumber(funnel[conversion.to], null);
    if (fromCount > 0 && toCount !== null) {
      lines.push('');
      lines.push(`Конверсия "${escapeHtml(conversion.label || `${conversion.from} -> ${conversion.to}`)}": <b>${formatPercent(toCount / fromCount)}</b>`);
    }
  }

  if (ga4.countries?.length > 0) {
    lines.push('');
    lines.push('<b>География (топ стран):</b>');
    for (const c of ga4.countries.slice(0, 5)) {
      lines.push(`• ${escapeHtml(c.country)}: <b>${formatNumber(c.users)}</b> юзеров (${formatNumber(c.sessions)} сессий)`);
    }
  }

  lines.push('');
  lines.push(
    `<blockquote>${
      isLive(tone)
        ? 'Смотри на провалы между шагами воронки — там обычно лежит самый быстрый рост конверсии.'
        : 'Соотношение ключевых событий отражает эффективность прохождения пользовательской воронки.'
    }</blockquote>`
  );

  return lines.join('\n');
}

export function renderGa4ChannelsReport({ project = null, period = '7d', ga4 }) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const title = project?.hasRadio
    ? `🎚 Каналы, экраны и пресеты DSP · ${projectTitle(project)}`
    : `🧩 Кастомные параметры GA4 · ${projectTitle(project)}`;
  const lines = [
    `<b>${escapeHtml(title)} (${periodLabel})</b>`,
    '',
  ];

  if (ga4?.status !== 'ok') {
    lines.push(formatSourceUnavailable('GA4', ga4));
    return lines.join('\n');
  }

  const dims = ga4.customDimensions || {};
  const specs = Array.isArray(project?.customDimensions) && project.customDimensions.length > 0
    ? project.customDimensions
    : RADIO_DEFAULT_CUSTOM_DIMENSIONS;

  for (const spec of specs) {
    lines.push(`<b>${escapeHtml(spec.title)}:</b>`);
    const items = dims[spec.key];
    if (!items || items.length === 0) {
      lines.push('• Пока нет данных (либо кастомный параметр ещё не накопился в GA4)');
    } else {
      for (const item of items.slice(0, 6)) {
        lines.push(`• <code>${escapeHtml(item.key)}</code>: <b>${formatNumber(item.count)}</b>`);
      }
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}

export function renderMetrikaReport({ project = null, period = '7d', metrika }) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const lines = [
    `<b>🟡 Яндекс Метрика · ${escapeHtml(projectTitle(project))} (${periodLabel})</b>`,
    '',
  ];

  if (metrika?.status !== 'ok') {
    lines.push(formatSourceUnavailable('Яндекс Метрика', metrika));
    return lines.join('\n');
  }

  const s = metrika.summary;
  lines.push(
    `• Визиты: <b>${formatNumber(s.visits)}</b> · Посетители: <b>${formatNumber(s.users)}</b>`
  );
  lines.push(
    `• Отказы: <b>${formatPercent(s.bounceRate, true)}</b> · Глубина: <b>${formatDecimal(s.pageDepth, 2)}</b> · Среднее время: <b>${formatDuration(s.avgDurationSec)}</b>`
  );

  if (metrika.sources?.length > 0) {
    lines.push('');
    lines.push('<b>Источники трафика:</b>');
    for (const src of metrika.sources) {
      const brPart = src.bounceRate !== null && src.bounceRate !== undefined
        ? ` · отказы <b>${formatPercent(src.bounceRate, true)}</b>`
        : '';
      const durPart = src.avgDurationSec !== null && src.avgDurationSec !== undefined
        ? ` · ${formatDuration(src.avgDurationSec)}`
        : '';
      lines.push(`• ${escapeHtml(src.name)}: <b>${formatNumber(src.visits)}</b> визитов (${formatNumber(src.users)} юзеров)${brPart}${durPart}`);
    }
  }

  if (metrika.devices?.length > 0) {
    lines.push('');
    lines.push('<b>Устройства:</b>');
    for (const dev of metrika.devices) {
      lines.push(`• ${escapeHtml(dev.name)}: <b>${formatNumber(dev.visits)}</b>`);
    }
  }

  lines.push('');
  lines.push('<b>Достижения целей:</b>');
  if (!metrika.goals || metrika.goals.length === 0) {
    lines.push('• Цели не найдены или ещё не срабатывали за период');
  } else {
    for (const g of metrika.goals) {
      lines.push(`• ${escapeHtml(g.name)}: <b>${formatNumber(g.reaches)}</b>`);
    }
  }

  return lines.join('\n');
}

export function renderSeoOverviewReport({ project = null, seo, gsc, yandexWm, bing, tone = 'live' }) {
  const showYandexWm = project ? Boolean(project.yandexWebmasterHost || project.yandexOauthToken) : true;
  const showBing = project ? Boolean(project.bingApiKey) : true;
  const lines = [
    `<b>🔍 Поиск и SEO · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${formatMskTime()} МСК</i>`,
    '',
  ];

  if (seo?.status === 'ok') {
    lines.push(
      `<b>Технический индекс SEO:</b> ${scoreBadge(seo.score)} <b>${seo.score}/100</b> <code>[${progressBar(seo.score)}]</code>`
    );
    lines.push(
      `🟢 Ок: <b>${seo.counts.ok}</b> · 🟡 Внимание: <b>${seo.counts.warn}</b> · 🔴 Ошибки: <b>${seo.counts.fail}</b> · TTFB: <b>${seo.ttfbMs} мс</b>`
    );
  } else {
    lines.push('🔴 Не удалось провести живую проверку сайта.');
  }

  lines.push('');
  if (gsc?.status === 'ok') {
    lines.push(
      `<b>Google Search (28д):</b> <b>${formatNumber(gsc.totals.clicks)}</b> кликов · <b>${formatNumber(gsc.totals.impressions)}</b> показов · CTR <b>${formatPercent(gsc.totals.ctr)}</b> · Позиция <b>${formatDecimal(gsc.totals.position, 1)}</b>`
    );
  } else {
    lines.push(formatSourceUnavailable('Google Search Console', gsc));
  }

  if (showYandexWm) {
    if (yandexWm?.status === 'ok') {
      if (yandexWm.notLoadedYet) {
        lines.push(
          `<b>Яндекс Вебмастер:</b> ${yandexWm.verified ? '🟢 сайт подтверждён' : '🟡 не подтверждён'} (индекс ещё загружается)`
        );
      } else if (yandexWm.limitedScope) {
        lines.push(
          `<b>Яндекс Вебмастер:</b> ${yandexWm.verified ? '🟢 сайт подтверждён' : '🟡 не подтверждён'} (<code>${escapeHtml(yandexWm.hostUrl || '')}</code>)`
        );
      } else {
        lines.push(
          `<b>Яндекс Вебмастер:</b> ИКС <b>${formatNumber(yandexWm.sqi)}</b> · В поиске <b>${formatNumber(yandexWm.searchablePages)}</b> · Исключено <b>${formatNumber(yandexWm.excludedPages)}</b> · Проблем <b>${formatNumber(yandexWm.activeProblems?.length || 0)}</b>`
        );
      }
    } else {
      lines.push(formatSourceUnavailable('Яндекс Вебмастер', yandexWm));
    }
  }

  if (showBing) {
    if (bing?.status === 'ok') {
      lines.push(
        `<b>Bing Webmaster (28д):</b> <b>${formatNumber(bing.clicks28d)}</b> кликов · <b>${formatNumber(bing.impressions28d)}</b> показов · В индексе <b>${formatNumber(bing.crawl?.inIndex)}</b>`
      );
    } else {
      lines.push(formatSourceUnavailable('Bing Webmaster', bing));
    }
  }

  const tips = buildRecommendations({ project, seo, tone });
  lines.push('');
  lines.push(`<b>${isLive(tone) ? '💡 Что делать дальше:' : '💡 Рекомендации:'}</b>`);
  lines.push(`<blockquote>${tips.map((t) => `• ${escapeHtml(t)}`).join('\n')}</blockquote>`);

  const snapshot = makeCopyableSnapshot(
    `${project?.shortName || projectTitle(project)} SEO ${seo?.score ?? '?'}/100 | TTFB ${seo?.ttfbMs ?? '?'}ms | SSL ${seo?.tls?.daysRemaining ?? '?'}d | GSC ${gsc?.status === 'ok' ? gsc.totals.clicks + 'c' : 'n/a'}`,
    256
  );

  return { html: lines.join('\n'), snapshotText: snapshot };
}

export function renderSeoAuditReport({ project = null, seo, tone = 'live' }) {
  const lines = [
    `<b>🧪 Полный технический SEO-аудит · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${escapeHtml(seo?.siteUrl || project?.siteUrl || '')} · ${formatMskTime()} МСК</i>`,
    '',
  ];

  if (!seo || seo.status !== 'ok') {
    lines.push('🔴 Не удалось выполнить аудит сайта.');
    return { html: lines.join('\n'), snapshotText: 'SEO audit failed' };
  }

  lines.push(
    `Итог: ${scoreBadge(seo.score)} <b>${seo.score}/100</b> <code>[${progressBar(seo.score)}]</code>`
  );
  lines.push('');

  for (const chk of seo.checks || []) {
    lines.push(
      `${statusBadge(chk.status)} <b>${escapeHtml(chk.label)}</b>\n   <i>${escapeHtml(chk.detail)}</i>`
    );
  }

  const fails = (seo.checks || []).filter((c) => c.status === 'fail');
  lines.push('');
  lines.push(
    `<blockquote>${
      fails.length === 0
        ? isLive(tone)
          ? 'По технической базе сайт чистый — поисковики и соцсети читают всё как надо.'
          : 'Все ключевые технические SEO-проверки пройдены без критических ошибок.'
        : `Найдено критичных пунктов: ${fails.length}. Начни с них в первую очередь.`
    }</blockquote>`
  );

  const snapshot = makeCopyableSnapshot(
    `${project?.shortName || 'SEO'} Audit: ${seo.score}/100 (ok:${seo.counts.ok}, warn:${seo.counts.warn}, fail:${seo.counts.fail}, TTFB:${seo.ttfbMs}ms)`,
    256
  );

  return { html: lines.join('\n'), snapshotText: snapshot };
}

export function renderGscReport({ project = null, gsc }) {
  const lines = [
    `<b>🔎 Google Search Console · ${escapeHtml(projectTitle(project))} (28 дней)</b>`,
    '',
  ];

  if (gsc?.status !== 'ok') {
    lines.push(formatSourceUnavailable('Google Search Console', gsc));
    return lines.join('\n');
  }

  const t = gsc.totals;
  lines.push(
    `• Клики: <b>${formatNumber(t.clicks)}</b> · Показы: <b>${formatNumber(t.impressions)}</b>`
  );
  lines.push(
    `• CTR: <b>${formatPercent(t.ctr)}</b> · Средняя позиция: <b>${formatDecimal(t.position, 1)}</b>`
  );

  lines.push('');
  lines.push('<b>Топ запросов:</b>');
  if (gsc.queriesAvailable === false) {
    lines.push('• Список запросов недоступен.');
  } else if (!gsc.topQueries?.length) {
    lines.push('• Запросов за период пока нет (сайт набирает показы)');
  } else {
    for (const q of gsc.topQueries.slice(0, 10)) {
      lines.push(
        `• "${escapeHtml(q.query)}" — <b>${formatNumber(q.clicks)}</b> кл. / ${formatNumber(q.impressions)} пок. · поз. ${formatDecimal(q.position, 1)}`
      );
    }
  }

  if (gsc.sitemaps?.length > 0) {
    lines.push('');
    lines.push('<b>Карты сайта (Sitemaps):</b>');
    for (const sm of gsc.sitemaps) {
      lines.push(
        `• <code>${escapeHtml(sm.path)}</code> — отправлено: <b>${formatNumber(sm.submitted)}</b>, ошибок: <b>${formatNumber(sm.errors)}</b>`
      );
    }
  }

  return lines.join('\n');
}

export function renderSearchEnginesReport({ project = null, yandexWm, bing }) {
  const lines = [
    `<b>🧭 Яндекс Вебмастер и Bing · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${formatMskTime()} МСК</i>`,
    '',
  ];

  if (yandexWm?.status === 'ok') {
    lines.push('<b>Яндекс Вебмастер:</b>');
    if (yandexWm.notLoadedYet) {
      lines.push(
        `• Статус хоста: ${yandexWm.verified ? '🟢 права подтверждены' : '🟡 права не подтверждены'}`
      );
      lines.push('• Сайт недавно добавлен — Яндекс Вебмастер ещё загружает индекс и ИКС.');
    } else if (yandexWm.limitedScope) {
      lines.push(
        `• Статус хоста: ${yandexWm.verified ? '🟢 права подтверждены' : '🟡 права не подтверждены'}`
      );
      lines.push(
        '• Полные метрики ИКС/диагностики появятся после добавления права webmaster:verify в OAuth-приложении.'
      );
    } else {
      lines.push(
        `• ИКС: <b>${formatNumber(yandexWm.sqi)}</b> · Страниц в поиске: <b>${formatNumber(yandexWm.searchablePages)}</b> · Исключено: <b>${formatNumber(yandexWm.excludedPages)}</b>`
      );
      if (yandexWm.activeProblems?.length > 0) {
        lines.push(`• Активные проблемы (${yandexWm.activeProblems.length}):`);
        for (const p of yandexWm.activeProblems.slice(0, 5)) {
          lines.push(`  🔴 <code>${escapeHtml(p.code)}</code> (${escapeHtml(p.severity)})`);
        }
      } else {
        lines.push(yandexWm.diagnosticsAvailable === false
          ? '• Диагностика недоступна.' : '• Диагностика: 🟢 активных проблем нет');
      }
    }
  } else {
    lines.push(formatSourceUnavailable('Яндекс Вебмастер', yandexWm));
  }

  lines.push('');

  if (bing?.status === 'ok') {
    lines.push('<b>Bing Webmaster (28 дней):</b>');
    lines.push(
      `• Клики: <b>${formatNumber(bing.clicks28d)}</b> · Показы: <b>${formatNumber(bing.impressions28d)}</b>`
    );
    lines.push(
      `• В индексе: <b>${formatNumber(bing.crawl?.inIndex)}</b> · Просканировано: <b>${formatNumber(bing.crawl?.crawledPages)}</b> · Ошибки обхода: <b>${formatNumber(bing.crawl?.crawlErrors)}</b>`
    );
    if (bing.topQueries?.length > 0) {
      lines.push('• Топ запросов Bing:');
      for (const q of bing.topQueries.slice(0, 5)) {
        lines.push(`  "${escapeHtml(q.query)}" — ${formatNumber(q.clicks)} кл. / ${formatNumber(q.impressions)} пок.`);
      }
    }
  } else {
    lines.push(formatSourceUnavailable('Bing Webmaster', bing));
  }

  return lines.join('\n');
}

export function renderIndexNowReport({ project = null, result, tone = 'live' }) {
  const allUrls = Array.isArray(result.urls) ? result.urls : [];
  const visibleUrls = allUrls.slice(0, 20);
  const hiddenCount = allUrls.length - visibleUrls.length;
  const lines = [
    `<b>🚀 Результат отправки в IndexNow · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${formatMskTime()} МСК</i>`,
    '',
    ...(allUrls.length ? [`<b>Отправленные URL (${allUrls.length}):</b>`] : [escapeHtml(result.reason || 'Не удалось отправить URL')]),
    ...visibleUrls.map((u) => `• <code>${escapeHtml(u)}</code>`),
    ...(hiddenCount > 0 ? [`<i>… и ещё ${hiddenCount} URL</i>`] : []),
    '',
    '<b>Ответ поисковиков:</b>',
    ...(result.results || []).map(
      (r) => `${r.ok ? '🟢' : '🔴'} <b>${escapeHtml(r.name)}:</b> ${escapeHtml(r.detail)}`
    ),
    '',
    `<blockquote>${
      result.status === 'ok'
        ? isLive(tone)
          ? 'Оба узла приняли запрос. Время обхода определяют поисковики.'
          : 'Уведомления успешно приняты поисковыми системами.'
        : 'Часть узлов вернула ошибку. Проверь доступность файла ключа IndexNow в техаудите.'
    }</blockquote>`,
  ];
  return lines.join('\n');
}

export function renderClarityReport({ project = null, clarity, tone = 'live' }) {
  const lines = [
    `<b>🎯 Microsoft Clarity · ${escapeHtml(projectTitle(project))} (последние 3 дня)</b>`,
    '',
  ];

  if (clarity?.status !== 'ok') {
    lines.push(formatSourceUnavailable('Microsoft Clarity', clarity));
    return lines.join('\n');
  }

  const f = clarity.frustration || {};
  lines.push(
    `• Сессии: <b>${formatNumber(clarity.totalSessions)}</b> · Уникальных: <b>${formatNumber(clarity.distinctUsers)}</b> · Скролл: <b>${Math.round(finiteNumber(clarity.avgScrollDepth))}%</b>`
  );
  lines.push('');
  lines.push('<b>Сигналы неудобства (UX-трение):</b>');
  lines.push(`• Rage clicks (яростные клики): <b>${formatNumber(f.rageClicks)}</b>`);
  lines.push(`• Dead clicks (клики по некликабельному): <b>${formatNumber(f.deadClicks)}</b>`);
  lines.push(`• Quickbacks (быстрый возврат): <b>${formatNumber(f.quickbacks)}</b>`);
  lines.push(`• Excessive scroll (лишний скролл): <b>${formatNumber(f.excessiveScroll)}</b>`);

  if (clarity.devices?.length > 0) {
    lines.push('');
    lines.push(
      `<b>Устройства:</b> ${clarity.devices.map((d) => `${escapeHtml(d.name)} (${formatNumber(d.sessions)})`).join(' · ')}`
    );
  }
  if (clarity.countries?.length > 0) {
    lines.push(
      `<b>Страны:</b> ${clarity.countries.map((c) => `${escapeHtml(c.name)} (${formatNumber(c.sessions)})`).join(' · ')}`
    );
  }

  if (clarity.fromCache) {
    lines.push('');
    lines.push(
      `<i>Кэш Clarity (лимит 10 запросов/сутки, обновление раз в 4ч)${clarity.notice ? ` · ${escapeHtml(clarity.notice)}` : ''}</i>`
    );
  }

  const tips = buildRecommendations({ project, clarity, tone });
  lines.push('');
  lines.push(`<blockquote>${tips.map((t) => `• ${escapeHtml(t)}`).join('\n')}</blockquote>`);

  return lines.join('\n');
}

export function renderPageSpeedReport({ project = null, psi, tone = 'live' }) {
  const lines = [
    `<b>⚡ Скорость и Core Web Vitals · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${formatMskTime()} МСК${psi?.fromCache ? ' · кэш 1ч' : ''}</i>`,
    '',
  ];

  if (!psi || psi.status !== 'ok') {
    lines.push(formatSourceUnavailable('PageSpeed Insights', psi));
    return lines.join('\n');
  }

  const renderStrategy = (title, s) => {
    if (!s || s.status !== 'ok') {
      lines.push(`<b>${title}:</b> 🔴 ${escapeHtml(s?.reason || 'ошибка')}`);
      lines.push('');
      return;
    }
    const sc = s.scores || {};
    const v = s.vitals || {};
    lines.push(`<b>${title}:</b>`);
    lines.push(
      `   ${scoreBadge(sc.performance)} Скорость: <b>${sc.performance ?? '—'}</b> · ${scoreBadge(sc.seo)} SEO: <b>${sc.seo ?? '—'}</b> · ${scoreBadge(sc.accessibility)} Доступность: <b>${sc.accessibility ?? '—'}</b> · ${scoreBadge(sc.bestPractices)} Практики: <b>${sc.bestPractices ?? '—'}</b>`
    );
    lines.push(
      `   LCP: <code>${escapeHtml(v.lcp || '—')}</code> · CLS: <code>${escapeHtml(v.cls || '—')}</code> · FCP: <code>${escapeHtml(v.fcp || '—')}</code> · TBT: <code>${escapeHtml(v.tbt || '—')}</code> · TTFB: <code>${escapeHtml(v.ttfb || '—')}</code>`
    );
    if (s.opportunities?.length > 0) {
      lines.push('   Точки роста:');
      for (const opp of s.opportunities) {
        const extra = opp.displayValue ? ` (${escapeHtml(opp.displayValue)})` : '';
        lines.push(`   • ${escapeHtml(opp.title)}${extra}`);
      }
    }
    lines.push('');
  };

  renderStrategy('📱 Mobile', psi.mobile);
  renderStrategy('🖥 Desktop', psi.desktop);

  const tips = buildRecommendations({ project, psi, tone });
  lines.push(`<blockquote>${tips.map((t) => `• ${escapeHtml(t)}`).join('\n')}</blockquote>`);

  return lines.join('\n');
}

export function renderSettingsReport({ project = null, settings, tone = 'live' }) {
  const hour = String(settings.digest_hour_msk ?? 9).padStart(2, '0');
  const min = String(settings.digest_minute_msk ?? 30).padStart(2, '0');
  const toneLabel = settings.tone === 'business' ? '💼 Деловой' : '🔥 Живой свой';

  return [
    '<b>⚙️ Автоотчёты и настройки</b>',
    '',
    ...(project ? [`• Активный проект: <b>${escapeHtml(project.name)}</b> (<code>${escapeHtml(projectHost(project))}</code>)`] : []),
    `• Утренний дайджест: <b>${settings.digest_enabled ? `Включён (${hour}:${min} МСК)` : 'Выключен'}</b>`,
    `• Итоги недели (Пн 10:00 МСК): <b>${settings.weekly_enabled ? 'Включены' : 'Выключены'}</b>`,
    `• 24/7 Watchdog-алерты: <b>${settings.alerts_enabled ? 'Включены' : 'Выключены'}</b>${project?.notifyNewUsers || project?.notifyNewPayments ? ` (${[project.notifyNewUsers ? 'юзеры' : null, project.notifyNewPayments ? 'оплаты/ноты' : null].filter(Boolean).join(', ')})` : ''}`,
    `• Тон отчётов: <b>${toneLabel}</b>`,
    '',
    `<blockquote>${
      isLive(tone)
        ? 'Watchdog каждые 10 минут проверяет все подключённые сайты, API, SSL и теги аналитики. При сбое прилетит красный сигнал, а после починки — зелёное подтверждение.'
        : 'Мониторинг выполняет проверку доступности всех подключённых сайтов, API, сертификатов TLS и тегов аналитики каждые 10 минут.'
    }</blockquote>`,
  ].join('\n');
}

export function renderProductStatusReport({ project = null, product, tone = 'live' }) {
  const lines = [
    `<b>🎛 Статус студии · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>Срез на ${formatMskTime()} МСК</i>`,
    '',
  ];

  if (product?.status === 'not_configured') {
    lines.push(formatSourceUnavailable('API студии', product));
    return lines.join('\n');
  }

  if (!product || product.status !== 'ok') {
    lines.push('🔴 <b>Локальный API студии не отвечает.</b>');
    lines.push(`Причина: <code>${escapeHtml(product?.api?.error || 'нет соединения')}</code>`);
    return lines.join('\n');
  }

  lines.push(
    `🟢 API в норме (<code>${product.api.ttfbMs} мс</code>) · Воркер: ${product.workerAlive ? '🟢 жив' : '🔴 остановлен'}${product.queuePaused ? ' · ⏸ очередь на паузе' : ''}`
  );
  lines.push(
    `• Очередь: <b>${formatNumber(product.queuedCount)}</b> · В работе: <b>${formatNumber(product.runningCount)}</b>${product.toolsCount !== null ? ` · Инструментов: <b>${formatNumber(product.toolsCount)}</b>` : ''}`
  );
  const providersText = product.activeProviders?.length > 0
    ? `${product.paymentProviderMode || '—'} (активны: ${product.activeProviders.join(', ')})`
    : (product.paymentProviderMode || '—');
  const midiText = product.midiEngine ? ` · MIDI: <code>${escapeHtml(product.midiEngine)}</code>` : '';
  lines.push(
    `• Режим доступа: <code>${escapeHtml(product.accessControlMode || '—')}</code> · Оплата: <code>${escapeHtml(providersText)}</code>${midiText}`
  );

  if (product.db?.status === 'ok') {
    const { users, jobs, payments } = product.db;
    lines.push('');
    lines.push('<b>Пользователи и задачи (SQLite):</b>');
    lines.push(
      `• Юзеры: <b>${formatNumber(users.total)}</b> (одобрены: <b>${formatNumber(users.approved)}</b> · ждут: <b>${formatNumber(users.pending)}</b>)`
    );
    lines.push(
      `• Новые: <b>${formatNumber(users.new24h)}</b> за 24ч / <b>${formatNumber(users.new7d)}</b> за 7д · Активны 24ч: <b>${formatNumber(users.active24h)}</b>`
    );
    lines.push(
      `• Задачи: <b>${formatNumber(jobs.last24h)}</b> за 24ч / <b>${formatNumber(jobs.last7d)}</b> за 7д / <b>${formatNumber(jobs.total)}</b> всего (ошибок 24ч: <b>${formatNumber(jobs.failed24h)}</b>)`
    );

    lines.push('');
    lines.push('<b>Реальные оплаты (без mock):</b>');
    lines.push(
      `• 24ч: <b>${formatNumber(payments.paid24h)}</b> опл. на <b>${formatNumber(payments.revenue24hRub)} ₽</b>`
    );
    lines.push(
      `• 7д: <b>${formatNumber(payments.paid7d)}</b> опл. на <b>${formatNumber(payments.revenue7dRub)} ₽</b> · Всего: <b>${formatNumber(payments.revenueTotalRub)} ₽</b> (в ожидании: <b>${formatNumber(payments.pendingCount)}</b>)`
    );
    if (payments.byProvider?.length > 0) {
      const breakdown = payments.byProvider
        .map((p) => `${escapeHtml(p.provider)}: ${formatNumber(p.paid)}/${formatNumber(p.invoices)} (${formatNumber(p.revenueRub)} ₽)`)
        .join(' · ');
      lines.push(`• По провайдерам: ${breakdown}`);
    }
    if (product.db.sheetUnlocks) {
      const sh = product.db.sheetUnlocks;
      lines.push(
        `• Разблокировки нот: <b>${formatNumber(sh.last7d)}</b> за 7д / <b>${formatNumber(sh.total)}</b> всего (<b>${formatNumber(sh.revenueTotalRub)} ₽</b>)`
      );
    }

    if (jobs.topTools7d?.length > 0) {
      lines.push('');
      lines.push('<b>Топ инструментов за 7д:</b>');
      for (const t of jobs.topTools7d) {
        lines.push(`• <code>${escapeHtml(t.toolId)}</code>: <b>${formatNumber(t.count)}</b>`);
      }
    }
  } else if (product.db) {
    lines.push('');
    lines.push(formatSourceUnavailable('SQLite студии', product.db));
  }

  lines.push('');
  lines.push(
    `<blockquote>${
      isLive(tone)
        ? 'Открой вкладку "A/B-тест" ниже, чтобы видеть живое сравнение вариантов пополнения.'
        : 'Для оценки эксперимента пополнений перейдите во вкладку "A/B-тест".'
    }</blockquote>`
  );

  return lines.join('\n');
}

export function renderProductAbReport({ project = null, product, tone = 'live' }) {
  const lines = [
    `<b>🧪 A/B-тест · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>Срез на ${formatMskTime()} МСК (без mock-оплат)</i>`,
    '',
  ];

  const ab = product?.abTest;
  if (!ab || ab.status !== 'ok') {
    lines.push(formatSourceUnavailable('Статистика A/B', ab));
    return lines.join('\n');
  }

  lines.push(
    `Эксперимент: <code>${escapeHtml(ab.experimentId)}</code> · Статус: <b>${ab.enabled ? '🟢 ВКЛ' : '⚪ ВЫКЛ'}</b>`
  );
  lines.push('');

  for (const key of ['A', 'B']) {
    const v = ab.variants?.[key];
    if (!v) continue;
    lines.push(`<b>Вариант ${key}:</b>`);
    lines.push(
      `• Юзеры: <b>${formatNumber(v.users)}</b> · Оплатили: <b>${formatNumber(v.paidUsers)}</b> (CR <b>${formatPercent(v.userConversionRate)}</b>)`
    );
    lines.push(
      `• Счета: <b>${formatNumber(v.paidCount)}</b> / ${formatNumber(v.invoicesTotal)} (оплата счёта <b>${formatPercent(v.invoiceConversionRate)}</b>)`
    );
    lines.push(
      `• Выручка: <b>${formatNumber(v.revenueRub)} ₽</b> · Ср. депозит: <b>${formatNumber(v.avgDepositRub)} ₽</b> · ARPU: <b>${formatNumber(v.arpuRub)} ₽</b>`
    );
    lines.push('');
  }

  const srm = ab.srm;
  if (srm) {
    if (!srm.ready) {
      lines.push(`<b>Контроль сплита (SRM):</b> ⚪ мало данных (${formatNumber(srm.total)} юзеров, нужно от 20)`);
    } else if (srm.warning) {
      lines.push(
        `<b>Контроль сплита (SRM):</b> 🔴 перекос! A=${formatPercent(srm.ratioA)} (chi2=${srm.chiSquare})`
      );
    } else {
      lines.push(
        `<b>Контроль сплита (SRM):</b> 🟢 ровно (A=${formatPercent(srm.ratioA)}, chi2=${srm.chiSquare})`
      );
    }
  }

  lines.push('');
  lines.push(
    `<blockquote>${
      isLive(tone)
        ? 'Выводы по победителю делаем не раньше 14 дней и ~100 оплат на вариант, чтобы не словить шум.'
        : 'Рекомендуется завершать оценку не ранее 14 календарных дней и достаточного объёма оплат.'
    }</blockquote>`
  );

  return lines.join('\n');
}

function directCampaignBadge(state, status) {
  if (state === 'ON' && status === 'ACCEPTED') return '🟢';
  if (state === 'ON' && status === 'MODERATION') return '⏳';
  if (state === 'ON') return '🟡';
  if (status === 'DRAFT') return '📝';
  if (state === 'SUSPENDED' || state === 'OFF') return '⏸';
  return '⚪';
}

export function renderDirectReport({ project = null, period = '7d', direct, tone = 'live' }) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const lines = [
    `<b>💰 Яндекс Директ · ${escapeHtml(projectTitle(project))} (${periodLabel})</b>`,
    `<i>${formatMskTime()} МСК${direct?.fromCache ? ' · кэш 10м' : ''}</i>`,
    '',
  ];

  if (!direct || direct.status !== 'ok') {
    lines.push(formatSourceUnavailable('Яндекс Директ', direct));
    return lines.join('\n');
  }

  if (direct.account?.available) {
    const pauseFlag = direct.account.pausedByDayBudget ? ' · 🟡 пауза по дневному бюджету' : '';
    const reserveNote = direct.account.reservedAmount > 0
      ? ` (доступно для перевода: <b>${formatNumber(direct.account.availableBalance)}</b>, резерв: <b>${formatNumber(direct.account.reservedAmount)}</b>)`
      : '';
    lines.push(
      `<b>Баланс (${escapeHtml(direct.login)}):</b> <b>${formatNumber(direct.account.balance)} ${escapeHtml(direct.account.currency)}</b>${reserveNote}${pauseFlag}`
    );
  }

  const t = direct.totals;
  lines.push('');
  lines.push(`<b>Итоги (${periodLabel}):</b>`);
  if (direct.reportAvailable === false) {
    lines.push('• Отчёт по статистике временно недоступен.');
  } else {
    lines.push(
      `• Показы: <b>${formatNumber(t.impressions)}</b> · Клики: <b>${formatNumber(t.clicks)}</b> · CTR: <b>${formatPercent(t.ctr, true)}</b>`
    );
    lines.push(
      `• Расход: <b>${formatNumber(t.cost)} ₽</b> · Ср. CPC: <b>${formatDecimal(t.avgCpc, 1)} ₽</b>`
    );
    lines.push(
      `• Конверсии: <b>${formatNumber(t.conversions)}</b>${t.cpa !== null ? ` · CPA: <b>${formatNumber(t.cpa)} ₽</b>` : ''}`
    );
  }

  if (direct.campaigns?.length > 0) {
    lines.push('');
    lines.push('<b>Кампании:</b>');
    for (const c of direct.campaigns.slice(0, 10)) {
      const badge = directCampaignBadge(c.state, c.status);
      const budgetPart = c.weeklyBudgetRub
        ? ` · ${formatNumber(c.weeklyBudgetRub)} ₽/нед${c.dailyBudget ? ` (~${formatNumber(c.dailyBudget)} ₽/д)` : ''}`
        : c.dailyBudget ? ` · бюджет ${formatNumber(c.dailyBudget)} ₽/д` : '';
      const clarPart = c.statusClarification && (c.status === 'MODERATION' || c.statusClarification !== 'Кампания остановлена')
        ? `\n   <i>${escapeHtml(c.statusClarification)}</i>`
        : '';
      lines.push(
        `${badge} <b>${escapeHtml(c.name)}</b> (<code>#${c.id}</code>)`
      );
      lines.push(
        `   Статус: <code>${escapeHtml(c.state)}/${escapeHtml(c.status)}</code>${budgetPart} · клики: <b>${formatNumber(c.clicks)}</b> · расход: <b>${formatNumber(c.cost)} ₽</b> · конв.: <b>${formatNumber(c.conversions)}</b>${clarPart}`
      );
    }
  }

  const tips = buildRecommendations({ project, direct, tone });
  lines.push('');
  lines.push(`<blockquote>${tips.map((item) => `• ${escapeHtml(item)}`).join('\n')}</blockquote>`);

  return lines.join('\n');
}

export function renderSourcesReport(config) {
  const flag = (ok) => (ok ? '🟢 настроен' : '⚪ не настроен');
  const googleAuthOk = isGoogleAuthConfigured(config);
  const googleAuthNote = googleAuthOk
    ? '🟢 ключ Google API активен'
    : '🟡 ID задан, но не найден ключ Google SA JSON / OAuth';

  const lines = [
    `<b>🔌 Подключённые источники · ${escapeHtml(projectTitle(config))}</b>`,
    '',
    `• <b>Сайт и SEO-сканер:</b> 🟢 активен (<code>${escapeHtml(config.siteUrl || '—')}</code>)`,
  ];

  if (config.hasRadio) {
    lines.push(`• <b>Радио API:</b> 🟢 настроен · SQLite: ${flag(Boolean(config.radioDbPath))}`);
  }
  if (config.hasProduct) {
    lines.push(`• <b>Студия API:</b> 🟢 настроен · A/B API: ${flag(Boolean(config.productInternalSecret))} · SQLite: ${flag(Boolean(config.productDbPath))}`);
  }

  const indexNowPayload = getIndexNowPayload(config);
  const indexNowStatus = indexNowPayload
    ? `🟢 настроен (${formatNumber(indexNowPayload.urlList.length)} URL${config.indexNowSitemapUrl ? ' + sitemap' : ''})`
    : '⚪ не настроен';
  lines.push(
    `• <b>Google Analytics 4:</b> ${config.ga4PropertyId ? `${googleAuthOk ? '🟢' : '🟡'} Property <code>${escapeHtml(config.ga4PropertyId)}</code>${config.gaMeasurementId ? ` (${escapeHtml(config.gaMeasurementId)})` : ''}` : '⚪ не настроен'}`,
    `• <b>Google Tag Manager:</b> ${config.gtmId ? `🟢 <code>${escapeHtml(config.gtmId)}</code>` : '⚪ не настроен'}`,
    `• <b>Google Search Console:</b> ${config.gscSiteUrl ? `${googleAuthOk ? '🟢' : '🟡'} <code>${escapeHtml(config.gscSiteUrl)}</code>` : '⚪ не настроен'}`,
    `• <b>Авторизация Google API:</b> ${googleAuthNote}`,
    `• <b>Яндекс Метрика:</b> ${flag(Boolean(config.yandexOauthToken && config.yandexMetrikaId))}`,
    `• <b>Яндекс Вебмастер:</b> ${flag(Boolean(config.yandexOauthToken && config.yandexWebmasterHost))}`,
    `• <b>Яндекс Директ:</b> ${config.hasDirect ? `🟢 <code>${escapeHtml(config.yandexDirectLogin)}</code>` : '⚪ не настроен'}`,
    `• <b>Microsoft Clarity:</b> ${flag(Boolean(config.clarityApiToken))}`,
    `• <b>Bing Webmaster:</b> ${flag(Boolean(config.bingApiKey))}`,
    `• <b>PageSpeed Insights:</b> 🟢 работает ${config.psiApiKey ? '(с ключом)' : '(без ключа, базовый лимит)'}`,
    `• <b>IndexNow:</b> ${indexNowStatus}`
  );

  return lines.join('\n');
}

export function renderWatchdogAlert({ projectName = 'Сайт', checkLabel, detail, tone = 'live' }) {
  return [
    `<b>🚨 Тревога Watchdog · ${escapeHtml(projectName)}</b>`,
    `<i>${formatMskTime()} МСК</i>`,
    '',
    `🔴 Сбой проверки: <b>${escapeHtml(checkLabel)}</b>`,
    `Детали: <code>${escapeHtml(detail)}</code>`,
    '',
    `<blockquote>${
      isLive(tone)
        ? 'Повторный шум приглушён на 6 часов. Как только поднимется обратно — сразу пришлю зелёное сообщение.'
        : 'Повторные уведомления по данному инциденту отключены на 6 часов. При восстановлении поступит уведомление.'
    }</blockquote>`,
  ].join('\n');
}

export function renderWatchdogRecovery({ projectName = 'Сайт', checkLabel, detail }) {
  return [
    `<b>✅ Восстановлено · ${escapeHtml(projectName)}</b>`,
    `<i>${formatMskTime()} МСК</i>`,
    '',
    `🟢 Проверка снова в норме: <b>${escapeHtml(checkLabel)}</b>`,
    `Статус: <code>${escapeHtml(detail)}</code>`,
  ].join('\n');
}

export function renderNewUserAlert({ project = null, user }) {
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || 'Без имени';
  const handle = user.username ? ` (@${escapeHtml(user.username)})` : '';
  const refNote = user.referredBy ? `\n• Пригласил: <code>user #${escapeHtml(user.referredBy)}</code>` : '';
  const idPart = user.externalId
    ? `<code>${escapeHtml(user.externalId)}</code> (user #${formatNumber(user.id)})`
    : `user #${formatNumber(user.id)}`;
  return [
    `<b>🆕 Новый пользователь · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${formatMskTime(user.createdAtMs)} МСК</i>`,
    '',
    `• Имя: <b>${escapeHtml(fullName)}</b>${handle}`,
    `• ID: ${idPart}`,
    `• Доступ: <code>${escapeHtml(user.accessStatus || '—')}</code>${refNote}`,
  ].join('\n');
}

export function renderNewUsersBatchAlert({ project = null, users = [] }) {
  const preview = users.slice(-5).map((u) => {
    const label = u.username ? `@${escapeHtml(u.username)}` : escapeHtml(u.firstName || `user #${u.id}`);
    return `• <b>${label}</b> (<code>#${formatNumber(u.id)}</code> · ${escapeHtml(u.accessStatus || '—')})`;
  });
  return [
    `<b>🆕 Новые пользователи (${formatNumber(users.length)}) · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${formatMskTime()} МСК</i>`,
    '',
    ...preview,
  ].join('\n');
}

function formatActorLabel(item) {
  if (item.username) return `@${escapeHtml(item.username)}`;
  if (item.firstName) return escapeHtml(item.firstName);
  if (item.emailMasked) return `<code>${escapeHtml(item.emailMasked)}</code>`;
  return `user #${formatNumber(item.userId)}`;
}

export function renderNewPaymentAlert({ project = null, payment }) {
  const bonusPart = payment.bonusRub > 0 ? ` (+${formatNumber(payment.bonusRub)} ₽ бонус)` : '';
  const abPart = payment.abVariant ? ` · A/B <code>${escapeHtml(payment.abVariant)}</code>` : '';
  const methodPart = payment.methodName ? ` (${escapeHtml(payment.methodName)})` : '';
  return [
    `<b>💳 Новая оплата · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${formatMskTime(payment.paidAtMs)} МСК</i>`,
    '',
    `• Сумма: <b>+${formatNumber(payment.amountRub)} ₽</b>${bonusPart}`,
    `• Провайдер: <code>${escapeHtml(payment.provider)}</code>${methodPart}${abPart}`,
    `• Пользователь: ${formatActorLabel(payment)} (<code>user #${formatNumber(payment.userId)}</code> · платёж #${formatNumber(payment.id)})`,
  ].join('\n');
}

export function renderNewPaymentsBatchAlert({ project = null, payments = [] }) {
  const totalRub = payments.reduce((sum, p) => sum + finiteNumber(p.amountRub), 0);
  const preview = payments.slice(-5).map((p) =>
    `• <b>+${formatNumber(p.amountRub)} ₽</b> via <code>${escapeHtml(p.provider)}</code> — ${formatActorLabel(p)}`
  );
  return [
    `<b>💳 Новые оплаты (${formatNumber(payments.length)} на ${formatNumber(totalRub)} ₽) · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${formatMskTime()} МСК</i>`,
    '',
    ...preview,
  ].join('\n');
}

export function renderNewSheetUnlockAlert({ project = null, unlock }) {
  const instPart = unlock.instrument ? ` · инструмент: <code>${escapeHtml(unlock.instrument)}</code>` : '';
  return [
    `<b>🎼 Разблокировка нот · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${formatMskTime(unlock.createdAtMs)} МСК</i>`,
    '',
    `• Тариф: <code>${escapeHtml(unlock.feature)}</code> · <b>${formatNumber(unlock.priceRub)} ₽</b>${instPart}`,
    `• Пользователь: ${formatActorLabel(unlock)} (<code>user #${formatNumber(unlock.userId)}</code> · #${formatNumber(unlock.id)})`,
  ].join('\n');
}

export function renderNewSheetUnlocksBatchAlert({ project = null, unlocks = [] }) {
  const totalRub = unlocks.reduce((sum, u) => sum + finiteNumber(u.priceRub), 0);
  const preview = unlocks.slice(-5).map((u) =>
    `• <code>${escapeHtml(u.feature)}</code> · <b>${formatNumber(u.priceRub)} ₽</b> — ${formatActorLabel(u)}`
  );
  return [
    `<b>🎼 Новые разблокировки нот (${formatNumber(unlocks.length)} на ${formatNumber(totalRub)} ₽) · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${formatMskTime()} МСК</i>`,
    '',
    ...preview,
  ].join('\n');
}

export function renderDirectSearchQueriesReport({ project = null, campaignId, period = '7d', data }) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const lines = [
    `<b>🔎 Поисковые запросы · #${escapeHtml(campaignId)} (${periodLabel})</b>`,
    `<i>${escapeHtml(projectTitle(project))} · ${formatMskTime()} МСК${data?.fromCache ? ' · кэш 10м' : ''}</i>`,
    '',
  ];
  if (!data || data.status === 'not_configured' || data.status === 'error') {
    lines.push(formatSourceUnavailable('Отчёт поисковых запросов', data));
    return lines.join('\n');
  }
  if (data.status === 'pending') {
    lines.push(`⏳ ${escapeHtml(data.reason || 'Отчёт ещё готовится в Яндексе.')}`);
    return lines.join('\n');
  }
  const t = data.totals || {};
  lines.push(
    `Всего фраз: <b>${formatNumber(data.totalQueries)}</b> · показы <b>${formatNumber(t.impressions)}</b> · клики <b>${formatNumber(t.clicks)}</b> · расход <b>${formatDecimal(t.cost, 2)} ₽</b> · конв. <b>${formatNumber(t.conversions)}</b>`
  );
  lines.push('');
  if (!data.queries?.length) {
    lines.push('Пока нет поисковых запросов с показами за выбранный период.');
    return lines.join('\n');
  }
  for (const q of data.queries.slice(0, 15)) {
    const br = q.bounceRate !== null && q.bounceRate !== undefined ? ` · отк. ${formatPercent(q.bounceRate, true)}` : '';
    lines.push(
      `• <b>${escapeHtml(q.query.slice(0, 90))}</b>\n   ${formatNumber(q.impressions)} пок. · ${formatNumber(q.clicks)} кл. · ${formatDecimal(q.cost, 2)} ₽${q.conversions > 0 ? ` · конв. ${formatNumber(q.conversions)}` : ''}${br}`
    );
  }
  return lines.join('\n');
}

export function renderDirectManageReport({ project = null, direct }) {
  const lines = [
    `<b>🎛 Управление кампаниями · ${escapeHtml(projectTitle(project))}</b>`,
    `<i>${formatMskTime()} МСК</i>`,
    '',
  ];
  if (!direct || direct.status !== 'ok') {
    lines.push(formatSourceUnavailable('Яндекс Директ', direct));
    return lines.join('\n');
  }
  if (direct.account?.available) {
    const reserve = direct.account.reservedAmount > 0
      ? ` (доступно: <b>${formatNumber(direct.account.availableBalance)}</b>, резерв: <b>${formatNumber(direct.account.reservedAmount)}</b>)`
      : '';
    lines.push(`Баланс: <b>${formatNumber(direct.account.balance)} ${escapeHtml(direct.account.currency)}</b>${reserve}`);
    lines.push('');
  }
  for (const c of direct.campaigns || []) {
    const budget = c.weeklyBudgetRub ? `${formatNumber(c.weeklyBudgetRub)} ₽/нед` : (c.dailyBudget ? `${formatNumber(c.dailyBudget)} ₽/д` : '—');
    lines.push(
      `${directCampaignBadge(c.state, c.status)} <b>${escapeHtml(c.name)}</b> (<code>#${c.id}</code>)\n   <code>${escapeHtml(c.state)}/${escapeHtml(c.status)}</code> · ${budget}`
    );
  }
  lines.push('');
  lines.push('<blockquote>Выбери кампанию кнопкой ниже. Все изменения запрашивают подтверждение.</blockquote>');
  return lines.join('\n');
}

export function renderDirectCampaignReport({ project = null, campaign, account = null }) {
  const lines = [
    `${directCampaignBadge(campaign.state, campaign.status)} <b>${escapeHtml(campaign.name)}</b>`,
    `<i>${escapeHtml(projectTitle(project))} · #${campaign.id} · ${formatMskTime()} МСК</i>`,
    '',
    `• Статус: <code>${escapeHtml(campaign.state)}/${escapeHtml(campaign.status)}</code>`,
  ];
  if (campaign.statusClarification) {
    lines.push(`• Пояснение: <i>${escapeHtml(campaign.statusClarification)}</i>`);
  }
  if (campaign.strategyType) {
    lines.push(`• Стратегия (${escapeHtml(campaign.budgetPlacement)}): <code>${escapeHtml(campaign.strategyType)}</code>`);
  }
  if (campaign.weeklyBudgetRub !== null && campaign.weeklyBudgetRub !== undefined) {
    lines.push(`• Недельный бюджет: <b>${formatNumber(campaign.weeklyBudgetRub)} ₽/нед</b>${campaign.dailyBudget ? ` (~${formatNumber(campaign.dailyBudget)} ₽/д)` : ''}`);
  } else if (campaign.dailyBudget) {
    lines.push(`• Дневной бюджет: <b>${formatNumber(campaign.dailyBudget)} ₽/д</b>`);
  }
  if (campaign.bidCeilingRub) {
    lines.push(`• Потолок ставки: <b>${formatNumber(campaign.bidCeilingRub)} ₽</b>`);
  }
  lines.push(
    `• За 7д: показы <b>${formatNumber(campaign.impressions)}</b> · клики <b>${formatNumber(campaign.clicks)}</b> · расход <b>${formatNumber(campaign.cost)} ₽</b> · конв. <b>${formatNumber(campaign.conversions)}</b>`
  );
  if (account?.available) {
    lines.push(`• Баланс аккаунта: <b>${formatNumber(account.balance)} ${escapeHtml(account.currency)}</b>`);
  }
  lines.push('');
  lines.push('<blockquote>Нажми действие ниже — бот сначала покажет подтверждение.</blockquote>');
  return lines.join('\n');
}

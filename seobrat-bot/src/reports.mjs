import { escapeHtml, makeCopyableSnapshot } from './telegram.mjs';
import { finiteNumber } from './reliability.mjs';
import { getIndexNowPayload } from './collectors/indexnow.mjs';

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

const EVENT_LABELS = {
  enter_ether: 'Вход в эфир',
  radio_play: 'Нажали Play',
  radio_pause: 'Пауза',
  channel_switch: 'Смена канала',
  view_change: 'Переключение экрана',
  dsp_toggle: 'Включение DSP EQ',
  dsp_preset_select: 'Выбор пресета DSP',
  waveform_moment_drop: 'Отметка на волне',
  chat_message_send: 'Сообщение в чат',
  language_switch: 'Смена языка',
};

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

function buildRecommendations({ seo, radio, ga4, metrika, clarity, psi, tone }) {
  const tips = [];

  if (radio && radio.status !== 'ok') {
    tips.push(
      isLive(tone)
        ? 'Радио-сервер сейчас не отвечает по локальному API. Срочно проверь сервис на сервере.'
        : 'Локальный API радио недоступен. Требуется проверка состояния сервиса.'
    );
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

  if (ga4?.status === 'ok') {
    const enter = Number(ga4.funnel?.enter_ether || 0);
    const play = Number(ga4.funnel?.radio_play || 0);
    if (enter >= 10 && play / enter < 0.5) {
      tips.push(
        isLive(tone)
          ? 'В эфир заходят, но до Play доходит меньше половины. Проверь скорость старта потока и первый экран.'
          : 'Конверсия из входа в воспроизведение ниже 50%. Рекомендуется проверить время старта аудиопотока.'
      );
    }
  }

  if (metrika?.status === 'ok' && metrika.summary.bounceRate > 45) {
    tips.push(
      `Отказы в Метрике ${formatPercent(metrika.summary.bounceRate, true)} — стоит посмотреть записи сессий в Clarity.`
    );
  }

  if (clarity?.status === 'ok') {
    const rage = Number(clarity.frustration?.rageClicks || 0);
    const dead = Number(clarity.frustration?.deadClicks || 0);
    if (rage > 5 || dead > 10) {
      tips.push(
        `В Clarity есть клики раздражения (${rage}) или мёртвые клики (${dead}) — проверь интерактивные элементы плеера.`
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
        ? 'Критичных просадок нет — всё дышит ровно. Можно спокойно прогнать IndexNow после обновлений на сайте.'
        : 'Критических отклонений не зафиксировано. Ресурс работает в штатном режиме.'
    );
  }

  return tips.slice(0, 4);
}

export function renderWelcome({ tone = 'live', firstName = '' }) {
  const greet = firstName ? `, ${escapeHtml(firstName)}` : '';
  if (isLive(tone)) {
    return [
      `<b>@SEOBRATkabot на связи${greet}</b> 🎛`,
      '',
      'Это твой пульт по <b>ToniVecherRadio</b> (<code>radio.tonivecher.online</code>).',
      'Здесь в одном месте: живой эфир и слушатели, GA4, Яндекс Метрика, поиск Google/Яндекс/Bing, Clarity, PageSpeed и круглосуточный сторож сайта.',
      '',
      '<blockquote>Жми любую кнопку внизу — всё тянется с живых источников без выдуманных цифр.</blockquote>',
    ].join('\n');
  }

  return [
    `<b>@SEOBRATkabot · Центр аналитики ToniVecherRadio</b>`,
    '',
    'Бот собирает оперативные данные по эфиру, посещаемости, поисковой видимости, поведенческим сигналам и доступности <code>radio.tonivecher.online</code>.',
    '',
    '<blockquote>Выберите раздел на нижней панели, чтобы открыть актуальный отчёт.</blockquote>',
  ].join('\n');
}

export function renderSummaryReport({
  period = '7d',
  tone = 'live',
  radio,
  seo,
  ga4,
  ga4Realtime,
  metrika,
  gsc,
  yandexWm,
}) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const lines = [
    `<b>📊 Главная сводка · ToniVecherRadio</b>`,
    `<i>Период: ${periodLabel} · ${formatMskTime()} МСК</i>`,
    '',
  ];

  // 1. Live radio block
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

  // 3. Traffic snapshot (GA4 + Metrika)
  lines.push(`<b>📈 Трафик (${periodLabel}):</b>`);
  if (ga4?.status === 'ok') {
    const rt = ga4Realtime?.status === 'ok' ? ` · онлайн 30м: <b>${formatNumber(ga4Realtime.activeUsers30m)}</b>` : '';
    lines.push(
      `   • <b>GA4:</b> <b>${formatNumber(ga4.summary.activeUsers)}</b> юзеров · <b>${formatNumber(ga4.summary.sessions)}</b> сессий · вовлечение <b>${formatPercent(ga4.summary.engagementRate)}</b> · Play: <b>${formatNumber(ga4.funnel?.radio_play || 0)}</b>${rt}`
    );
  } else {
    lines.push(`   • ${formatSourceUnavailable('GA4', ga4)}`);
  }

  if (metrika?.status === 'ok') {
    lines.push(
      `   • <b>Яндекс Метрика:</b> <b>${formatNumber(metrika.summary.visits)}</b> визитов · <b>${formatNumber(metrika.summary.users)}</b> юзеров · отказы <b>${formatPercent(metrika.summary.bounceRate, true)}</b> · ср. время <b>${formatDuration(metrika.summary.avgDurationSec)}</b>`
    );
  } else {
    lines.push(`   • ${formatSourceUnavailable('Яндекс Метрика', metrika)}`);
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

  if (yandexWm?.status === 'ok') {
    if (yandexWm.limitedScope) {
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

  // 5. Actionable recommendations
  const tips = buildRecommendations({ seo, radio, ga4, metrika, tone });
  lines.push('');
  lines.push(`<b>${isLive(tone) ? '💡 Что делать дальше:' : '💡 Рекомендации:'}</b>`);
  lines.push(`<blockquote>${tips.map((t) => `• ${escapeHtml(t)}`).join('\n')}</blockquote>`);

  const snapshotParts = [
    `ToniVecherRadio (${period})`,
    `SEO:${seo?.score ?? '?'}`,
    `Live:${radio?.status === 'ok' ? radio.totalListeners : 'DOWN'}`,
  ];
  if (ga4?.status === 'ok') snapshotParts.push(`GA4:${ga4.summary.activeUsers}u/${ga4.funnel?.radio_play || 0}play`);
  if (metrika?.status === 'ok') snapshotParts.push(`YM:${metrika.summary.visits}v`);
  if (gsc?.status === 'ok') snapshotParts.push(`GSC:${gsc.totals.clicks}c/${gsc.totals.impressions}i`);

  return {
    html: lines.join('\n'),
    snapshotText: makeCopyableSnapshot(snapshotParts.join(' | '), 256),
  };
}

export function renderRadioLiveReport({ radio, tone = 'live' }) {
  const lines = [
    '<b>📻 Живой эфир · ToniVecherRadio</b>',
    `<i>Срез на ${formatMskTime()} МСК</i>`,
    '',
  ];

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

export function renderRadioChatReport({ radio, tone = 'live' }) {
  const lines = [
    '<b>💬 Чат эфира · ToniVecherRadio</b>',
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

export function renderRadioMomentsReport({ radio, tone = 'live' }) {
  const lines = [
    '<b>✨ Отметки на волне · ToniVecherRadio</b>',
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

export function renderTrafficOverview({ period = '7d', tone = 'live', ga4, ga4Realtime, metrika }) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const lines = [
    `<b>📈 Трафик и вовлечение (${periodLabel})</b>`,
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
          .map((s) => `${escapeHtml(s.name)} (${formatNumber(s.visits)})`)
          .join(', ')}`
      );
    }
  } else {
    lines.push(formatSourceUnavailable('Яндекс Метрика', metrika));
  }

  lines.push('');
  lines.push(
    `<blockquote>${
      isLive(tone)
        ? 'Хорошее радио видно по длине сессии и нажатиям Play, а не просто по заходам. Открой "GA4 воронка" и "Каналы/DSP", чтобы увидеть глубину.'
        : 'Для детального анализа взаимодействия с плеером перейдите во вкладки "GA4 воронка" и "Каналы/DSP".'
    }</blockquote>`
  );

  return lines.join('\n');
}

export function renderGa4FunnelReport({ period = '7d', tone = 'live', ga4 }) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const lines = [
    `<b>🎛 Воронка событий GA4 (${periodLabel})</b>`,
    '',
  ];

  if (ga4?.status !== 'ok') {
    lines.push(formatSourceUnavailable('GA4', ga4));
    return lines.join('\n');
  }

  const funnel = ga4.funnel || {};
  for (const [eventKey, label] of Object.entries(EVENT_LABELS)) {
    lines.push(`• ${escapeHtml(label)}: <b>${formatNumber(funnel[eventKey])}</b>`);
  }

  const enter = finiteNumber(funnel.enter_ether, null);
  const play = finiteNumber(funnel.radio_play, null);
  if (enter > 0 && play !== null) {
    lines.push('');
    lines.push(`Конверсия "Вход в эфир → Play": <b>${formatPercent(play / enter)}</b>`);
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
        ? 'Если много "enter_ether", но мало "radio_play", значит люди заходят на экран, но не включают звук — стоит усилить призыв на входе.'
        : 'Соотношение событий входа и старта воспроизведения отражает эффективность первого экрана.'
    }</blockquote>`
  );

  return lines.join('\n');
}

export function renderGa4ChannelsReport({ period = '7d', ga4 }) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const lines = [
    `<b>🎚 Каналы, экраны и пресеты DSP (${periodLabel})</b>`,
    '',
  ];

  if (ga4?.status !== 'ok') {
    lines.push(formatSourceUnavailable('GA4', ga4));
    return lines.join('\n');
  }

  const dims = ga4.customDimensions || {};
  const renderBlock = (title, items) => {
    lines.push(`<b>${title}:</b>`);
    if (!items || items.length === 0) {
      lines.push('• Пока нет данных (либо кастомный параметр ещё не накопился в GA4)');
    } else {
      for (const item of items.slice(0, 6)) {
        lines.push(`• <code>${escapeHtml(item.key)}</code>: <b>${formatNumber(item.count)}</b>`);
      }
    }
    lines.push('');
  };

  renderBlock('Популярные каналы (channel_id)', dims.channels);
  renderBlock('Экраны интерфейса (view)', dims.views);
  renderBlock('Пресеты DSP эквалайзера (preset_id)', dims.presets);

  return lines.join('\n').trim();
}

export function renderMetrikaReport({ period = '7d', metrika }) {
  const periodLabel = PERIOD_LABELS[period] || 'за 7 дней';
  const lines = [
    `<b>🟡 Яндекс Метрика (${periodLabel})</b>`,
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
      lines.push(`• ${escapeHtml(src.name)}: <b>${formatNumber(src.visits)}</b> визитов (${formatNumber(src.users)} юзеров)`);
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

export function renderSeoOverviewReport({ seo, gsc, yandexWm, bing, tone = 'live' }) {
  const lines = [
    '<b>🔍 Поиск и SEO · Обзор</b>',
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

  if (yandexWm?.status === 'ok') {
    if (yandexWm.limitedScope) {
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

  if (bing?.status === 'ok') {
    lines.push(
      `<b>Bing Webmaster (28д):</b> <b>${formatNumber(bing.clicks28d)}</b> кликов · <b>${formatNumber(bing.impressions28d)}</b> показов · В индексе <b>${formatNumber(bing.crawl?.inIndex)}</b>`
    );
  } else {
    lines.push(formatSourceUnavailable('Bing Webmaster', bing));
  }

  const tips = buildRecommendations({ seo, tone });
  lines.push('');
  lines.push(`<b>${isLive(tone) ? '💡 Что делать дальше:' : '💡 Рекомендации:'}</b>`);
  lines.push(`<blockquote>${tips.map((t) => `• ${escapeHtml(t)}`).join('\n')}</blockquote>`);

  const snapshot = makeCopyableSnapshot(
    `SEO ${seo?.score ?? '?'}/100 | TTFB ${seo?.ttfbMs ?? '?'}ms | SSL ${seo?.tls?.daysRemaining ?? '?'}d | GSC ${gsc?.status === 'ok' ? gsc.totals.clicks + 'c' : 'n/a'}`,
    256
  );

  return { html: lines.join('\n'), snapshotText: snapshot };
}

export function renderSeoAuditReport({ seo, tone = 'live' }) {
  const lines = [
    '<b>🧪 Полный технический SEO-аудит</b>',
    `<i>${escapeHtml(seo?.siteUrl || '')} · ${formatMskTime()} МСК</i>`,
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
    `SEO Audit: ${seo.score}/100 (ok:${seo.counts.ok}, warn:${seo.counts.warn}, fail:${seo.counts.fail}, TTFB:${seo.ttfbMs}ms)`,
    256
  );

  return { html: lines.join('\n'), snapshotText: snapshot };
}

export function renderGscReport({ gsc }) {
  const lines = [
    '<b>🔎 Google Search Console (28 дней)</b>',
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

export function renderSearchEnginesReport({ yandexWm, bing }) {
  const lines = [
    '<b>🧭 Яндекс Вебмастер и Bing</b>',
    `<i>${formatMskTime()} МСК</i>`,
    '',
  ];

  if (yandexWm?.status === 'ok') {
    lines.push('<b>Яндекс Вебмастер:</b>');
    if (yandexWm.limitedScope) {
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

export function renderIndexNowReport({ result, tone = 'live' }) {
  const lines = [
    '<b>🚀 Результат отправки в IndexNow</b>',
    `<i>${formatMskTime()} МСК</i>`,
    '',
    ...(result.urls?.length ? ['<b>Отправленные URL:</b>'] : [escapeHtml(result.reason || 'Не удалось отправить URL')]),
    ...(result.urls || []).map((u) => `• <code>${escapeHtml(u)}</code>`),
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

export function renderClarityReport({ clarity, tone = 'live' }) {
  const lines = [
    '<b>🎯 Microsoft Clarity (последние 3 дня)</b>',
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

  const tips = buildRecommendations({ clarity, tone });
  lines.push('');
  lines.push(`<blockquote>${tips.map((t) => `• ${escapeHtml(t)}`).join('\n')}</blockquote>`);

  return lines.join('\n');
}

export function renderPageSpeedReport({ psi, tone = 'live' }) {
  const lines = [
    '<b>⚡ Скорость и Core Web Vitals (PageSpeed)</b>',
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

  const tips = buildRecommendations({ psi, tone });
  lines.push(`<blockquote>${tips.map((t) => `• ${escapeHtml(t)}`).join('\n')}</blockquote>`);

  return lines.join('\n');
}

export function renderSettingsReport({ settings, tone = 'live' }) {
  const hour = String(settings.digest_hour_msk ?? 9).padStart(2, '0');
  const min = String(settings.digest_minute_msk ?? 30).padStart(2, '0');
  const toneLabel = settings.tone === 'business' ? '💼 Деловой' : '🔥 Живой свой';

  return [
    '<b>⚙️ Автоотчёты и настройки</b>',
    '',
    `• Утренний дайджест: <b>${settings.digest_enabled ? `Включён (${hour}:${min} МСК)` : 'Выключен'}</b>`,
    `• Итоги недели (Пн 10:00 МСК): <b>${settings.weekly_enabled ? 'Включены' : 'Выключены'}</b>`,
    `• 24/7 Watchdog-алерты: <b>${settings.alerts_enabled ? 'Включены' : 'Выключены'}</b>`,
    `• Тон отчётов: <b>${toneLabel}</b>`,
    '',
    `<blockquote>${
      isLive(tone)
        ? 'Watchdog каждые 10 минут проверяет сайт, локальный API радио, SSL и теги аналитики. При сбое прилетит красный сигнал, а после починки — зелёное подтверждение.'
        : 'Мониторинг выполняет проверку доступности сайта, API радио, сертификата TLS и тегов аналитики каждые 10 минут.'
    }</blockquote>`,
  ].join('\n');
}

export function renderSourcesReport(config) {
  const flag = (ok) => (ok ? '🟢 настроен' : '⚪ не настроен');
  return [
    '<b>🔌 Подключённые источники данных</b>',
    '',
    `• <b>Сайт и SEO-сканер:</b> 🟢 активен (<code>${escapeHtml(config.siteUrl)}</code>)`,
    `• <b>Радио API:</b> 🟢 настроен · SQLite: ${flag(Boolean(config.radioDbPath))}`,
    `• <b>Google Analytics 4:</b> ${flag(Boolean(config.googleSaJsonPath && config.ga4PropertyId))}`,
    `• <b>Google Search Console:</b> ${flag(Boolean(config.googleSaJsonPath))}`,
    `• <b>Яндекс Метрика:</b> ${flag(Boolean(config.yandexOauthToken && config.yandexMetrikaId))}`,
    `• <b>Яндекс Вебмастер:</b> ${flag(Boolean(config.yandexOauthToken && config.yandexWebmasterHost))}`,
    `• <b>Microsoft Clarity:</b> ${flag(Boolean(config.clarityApiToken))}`,
    `• <b>Bing Webmaster:</b> ${flag(Boolean(config.bingApiKey))}`,
    `• <b>PageSpeed Insights:</b> 🟢 работает ${config.psiApiKey ? '(с ключом)' : '(без ключа, базовый лимит)'}`,
    `• <b>IndexNow:</b> ${flag(Boolean(getIndexNowPayload(config)))}`,
  ].join('\n');
}

export function renderWatchdogAlert({ checkLabel, detail, tone = 'live' }) {
  return [
    '<b>🚨 Тревога Watchdog · ToniVecherRadio</b>',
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

export function renderWatchdogRecovery({ checkLabel, detail }) {
  return [
    '<b>✅ Восстановлено · ToniVecherRadio</b>',
    `<i>${formatMskTime()} МСК</i>`,
    '',
    `🟢 Проверка снова в норме: <b>${escapeHtml(checkLabel)}</b>`,
    `Статус: <code>${escapeHtml(detail)}</code>`,
  ].join('\n');
}

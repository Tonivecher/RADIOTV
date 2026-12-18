import fs from 'node:fs';

const UPCOMING_SCHEDULE_SLOTS = 4;

export const CHANNELS = {
  'ch-main': {
    id: 'ch-main',
    name: 'Основной',
    title: 'Основной эфир',
    subtitle: 'Deep-tech и tech',
    frequency: '',
    mhz: '',
    accent: '#E85D2A',
    epochOffsetSec: 0,
  },
  'ch-deep': {
    id: 'ch-deep',
    name: 'Deep',
    title: 'Deep',
    subtitle: 'Deep и мягкий бас',
    frequency: '',
    mhz: '',
    accent: '#38BDF8',
    epochOffsetSec: 19420,
  },
  'ch-afterglow': {
    id: 'ch-afterglow',
    name: 'DeepTech',
    title: 'DeepTech',
    subtitle: 'DeepTech',
    frequency: '',
    mhz: '',
    accent: '#A78BFA',
    epochOffsetSec: 41890,
  },
};

export const CHANNEL_IDS = Object.keys(CHANNELS);

// Fixed broadcast anchor: Jan 1, 2026 00:00:00 UTC
const BROADCAST_EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);

export function formatTimecode(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function listIndexedSets(database) {
  return database.prepare(`
    SELECT id, seq_num, code, short_code, channel_id, filepath, duration_sec, waveform_refined
    FROM sets WHERE duration_sec > 0 ORDER BY seq_num ASC
  `).all();
}

export async function readAvailableSets(database) {
  const available = [];
  const rows = listIndexedSets(database);
  for (let i = 0; i < rows.length; i += 16) {
    const checked = await Promise.all(rows.slice(i, i + 16).map(async (row) => {
      try {
        return (await fs.promises.stat(row.filepath)).isFile() ? row : null;
      } catch {
        return null;
      }
    }));
    available.push(...checked.filter(Boolean));
  }
  return available;
}

function getChannelLineup(channelId, availableSets) {
  if (availableSets.length === 0) return [];

  const primary = availableSets.filter((s) => s.channel_id === channelId);
  const others = availableSets.filter((s) => s.channel_id !== channelId);

  const lineup = [];
  const maxLen = Math.max(primary.length, others.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < primary.length) lineup.push(primary[i]);
    if (channelId === 'ch-deep' && i < others.length) {
      lineup.push(others[(i * 3) % others.length]);
    } else if (channelId === 'ch-afterglow' && i < others.length) {
      lineup.push(others[(i * 5 + 1) % others.length]);
    }
  }

  const seen = new Set();
  const uniqueLineup = [];
  for (const s of lineup) {
    if (!seen.has(s.id)) {
      seen.add(s.id);
      uniqueLineup.push(s);
    }
  }
  return uniqueLineup.length > 0 ? uniqueLineup : availableSets;
}

function buildEmptyBroadcast(channelId, channelMeta, nowMs) {
  return {
    available: false,
    channelId,
    channelName: channelMeta.name,
    channelTitle: channelMeta.title,
    channelSubtitle: channelMeta.subtitle,
    setId: '',
    code: 'ЭФИР НЕДОСТУПЕН',
    shortCode: '',
    frequency: channelMeta.frequency,
    sonicTag: '',
    durationSec: 0,
    positionSec: 0,
    progress: 0,
    startsInSec: 0,
    startedAtMs: nowMs,
    nextSetId: '',
    nextCode: '',
    nextShortCode: '',
    nextSonicTag: '',
    streamUrl: '',
    schedule: [],
  };
}

function buildUpcomingSchedule(lineup, activeIdx, startsInSec, channelMeta, nowMs) {
  const schedule = [];
  let accumStartsIn = startsInSec;

  for (let step = 1; step <= UPCOMING_SCHEDULE_SLOTS; step++) {
    const row = lineup[(activeIdx + step) % lineup.length];
    schedule.push({
      setId: row.id,
      code: row.code,
      shortCode: row.short_code,
      sonicTag: channelMeta.subtitle,
      frequency: channelMeta.frequency,
      durationSec: row.duration_sec,
      durationFormatted: formatTimecode(row.duration_sec),
      startsInSec: accumStartsIn,
      startsAtMs: nowMs + accumStartsIn * 1000,
    });
    accumStartsIn += row.duration_sec;
  }

  return schedule;
}

/**
 * Deterministic Live Broadcast Clock for any of the 3 channels (`ch-main`, `ch-deep`, `ch-afterglow`).
 * Computes which anonymous set is on air right now and its exact playback second (`positionSec`).
 */
export function calculateBroadcast(
  channelId,
  nowMs,
  availableSets
) {
  const normalizedChannel = typeof channelId === 'string' && Object.hasOwn(CHANNELS, channelId)
    ? channelId
    : 'ch-main';
  const channelMeta = CHANNELS[normalizedChannel];
  const lineup = getChannelLineup(normalizedChannel, availableSets);

  if (lineup.length === 0) {
    return buildEmptyBroadcast(normalizedChannel, channelMeta, nowMs);
  }

  const totalCycleSec = lineup.reduce((acc, s) => acc + s.duration_sec, 0);
  const elapsedSec =
    Math.floor((nowMs - BROADCAST_EPOCH_MS) / 1000) + channelMeta.epochOffsetSec;
  const cyclePosSec = ((elapsedSec % totalCycleSec) + totalCycleSec) % totalCycleSec;

  let cursor = 0;
  let activeIdx = 0;
  let positionSec = 0;

  for (let i = 0; i < lineup.length; i++) {
    const dur = lineup[i].duration_sec;
    if (cyclePosSec < cursor + dur) {
      activeIdx = i;
      positionSec = cyclePosSec - cursor;
      break;
    }
    cursor += dur;
  }

  const currentRow = lineup[activeIdx];
  const nextRow = lineup[(activeIdx + 1) % lineup.length];
  const durationSec = currentRow.duration_sec;
  const startsInSec = Math.max(1, durationSec - positionSec);
  const progress = Number((positionSec / durationSec).toFixed(4));
  const schedule = buildUpcomingSchedule(
    lineup,
    activeIdx,
    startsInSec,
    channelMeta,
    nowMs
  );

  return {
    channelId: normalizedChannel,
    channelName: channelMeta.name,
    channelTitle: channelMeta.title,
    channelSubtitle: channelMeta.subtitle,
    accent: channelMeta.accent,
    setId: currentRow.id,
    code: currentRow.code,
    shortCode: currentRow.short_code,
    frequency: channelMeta.frequency,
    mhz: channelMeta.mhz,
    sonicTag: channelMeta.subtitle,
    durationSec,
    durationFormatted: formatTimecode(durationSec),
    positionSec,
    positionFormatted: formatTimecode(positionSec),
    progress,
    startsInSec,
    startedAtMs: nowMs - positionSec * 1000,
    endsAtMs: nowMs + startsInSec * 1000,
    nextSetId: nextRow.id,
    nextCode: nextRow.code,
    nextShortCode: nextRow.short_code,
    nextSonicTag: channelMeta.subtitle,
    streamUrl: `/api/radio/stream/${normalizedChannel}`,
    preloadNextUrl: `/api/radio/stream-set/${nextRow.id}`,
    schedule,
  };
}

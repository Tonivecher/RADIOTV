(() => {
  const get = (id) => document.getElementById(id);
  const audio = get('audio');
  const buttons = [...document.querySelectorAll('[data-channel]')];
  const query = new URLSearchParams(location.search);
  const copy = {
    en: {
      names: ['Terrace', 'Deep', 'DeepTech'],
      status: {
        loading: 'Connecting...',
        ready: 'Live radio',
        playing: 'Live',
        paused: 'Paused',
        error: 'Could not connect',
      },
      play: 'Listen live',
      pause: 'Pause',
      retry: 'Try again',
      sound: 'Unmute',
      mute: 'Mute',
      lite: 'Lite version',
      full: 'Full version ↗',
      channels: 'Channels',
    },
    ru: {
      names: ['Terrace', 'Deep', 'DeepTech'],
      status: {
        loading: 'Подключаемся...',
        ready: 'Прямой эфир',
        playing: 'В эфире',
        paused: 'На паузе',
        error: 'Нет связи',
      },
      play: 'Слушать эфир',
      pause: 'Пауза',
      retry: 'Повторить',
      sound: 'Включить звук',
      mute: 'Выключить звук',
      lite: 'Лайт-версия',
      full: 'Полная версия ↗',
      channels: 'Каналы',
    },
  };
  let language = query.get('lang');
  try {
    language ||= localStorage.getItem('radiotv_lang');
  } catch {}
  language = language === 'ru' ? 'ru' : 'en';
  let index = Math.max(
    0,
    buttons.findIndex((b) => b.dataset.channel === query.get('channel'))
  );
  let mode = 'loading';
  let intended = false;
  let muted = false;
  let tuning = false;
  let broadcast;
  let observed;
  let request;
  let generation = 0;
  let rollover;
  let stall;
  let playAttempt = 0;
  let candidates = [];
  let candidateIndex = 0;
  let fixedPosition;
  let seekStarted = false;
  const knownSets = new Map();

  function paint() {
    const t = copy[language];
    document.documentElement.lang = language;
    document.body.dataset.channel = buttons[index].dataset.channel;
    get('language').textContent = language === 'ru' ? 'EN' : 'RU';
    get('language').lang = language === 'ru' ? 'en' : 'ru';
    get('language').setAttribute('aria-label', language === 'ru' ? 'In English' : 'На русском');
    get('channels').setAttribute('aria-label', t.channels);
    buttons.forEach((button, i) => {
      button.textContent = t.names[i];
      button.setAttribute('aria-pressed', String(i === index));
    });
    get('title').textContent = t.names[index];
    get('genre').textContent = ['Minimal tech', 'Deep house', 'Deep tech'][index];
    get('status').textContent = t.status[mode];
    get('play').toggleAttribute('data-active', intended);
    get('play').setAttribute(
      'aria-label',
      intended ? t.pause : mode === 'error' ? t.retry : t.play
    );
    get('sound').setAttribute('aria-label', muted ? t.sound : t.mute);
    get('sound').setAttribute('aria-pressed', String(muted));
    get('edition').textContent = t.lite;
    get('full').href = get('brand').href = language === 'ru' ? '/?lang=ru' : '/';
    get('full').textContent = t.full;
    try {
      if (navigator.mediaSession) {
        navigator.mediaSession.playbackState = mode === 'playing' ? 'playing' : intended ? 'none' : 'paused';
      }
    } catch {}
  }

  function clock(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
  }
  function position() {
    return broadcast.positionSec + (Date.now() - observed) / 1000;
  }
  function time() {
    const sec = broadcast ? Math.min(broadcast.durationSec, position()) : 0;
    get('line').style.transform = 'scaleX(' + (broadcast ? sec / broadcast.durationSec : 0) + ')';
    get('elapsed').textContent = broadcast ? clock(sec) : '--:--';
    get('duration').textContent = broadcast ? clock(broadcast.durationSec) : '--:--';
  }

  function updateUrl() {
    try {
      history.replaceState(null, '', '?lang=' + language + '&channel=' + buttons[index].dataset.channel);
    } catch {}
  }

  function stop(nextMode) {
    ++playAttempt;
    intended = tuning = false;
    clearTimeout(stall);
    stall = undefined;
    audio.pause();
    audio.muted = muted;
    mode = nextMode;
    paint();
  }

  function playableUrls(live, id) {
    const pinned = '/api/radio/stream/' + id + '?set=' + encodeURIComponent(live.setId);
    const urls = Array.isArray(live.streamUrls) ? live.streamUrls : [];
    const sources = urls.flatMap((candidate) => {
      if (typeof candidate?.url !== 'string') return [];
      try {
        const url = new URL(candidate.url, location.href);
        if (!['http:', 'https:'].includes(url.protocol)) return [];
        if (url.origin === location.origin && url.pathname === '/api/radio/stream/' + id) {
          url.searchParams.set('set', live.setId);
        }
        return [url.href];
      } catch {
        return [];
      }
    });
    const origin = new URL(pinned + (urls.some((edge) => edge?.id !== 'origin') ? '&origin=1' : ''), location.href);
    return [...new Set([...sources, origin.href])];
  }

  function nextSource() {
    if (!intended || !broadcast || !candidates[candidateIndex + 1]) {
      stop('error');
      return;
    }
    fixedPosition = audio.currentTime > 0 ? audio.currentTime : position();
    loadSource(++candidateIndex);
  }

  function watch() {
    if (!intended || stall !== undefined) return;
    const attempt = playAttempt;
    const originalTime = audio.currentTime;
    stall = setTimeout(() => {
      stall = undefined;
      if (attempt === playAttempt && intended &&
          (tuning || audio.seeking || (audio.readyState < 3 && Math.abs(audio.currentTime - originalTime) < 0.05))) {
        nextSource();
      }
    }, audio.seeking ? 15000 : 12000);
  }

  function sync() {
    if (!intended || !tuning || !broadcast || !audio.readyState || audio.seeking) return;
    const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : broadcast.durationSec;
    const target = Math.max(0, Math.min(fixedPosition ?? position(), duration - 0.1));
    if (!seekStarted && Math.abs(audio.currentTime - target) > 1.5) {
      try {
        audio.currentTime = target;
        seekStarted = true;
        watch();
        if (audio.seeking || Math.abs(audio.currentTime - target) > 1.5) return;
      } catch {
        watch();
        return;
      }
    }
    if (audio.readyState < 3 || audio.paused) return;
    tuning = false;
    clearTimeout(stall);
    stall = undefined;
    audio.muted = muted;
    mode = 'playing';
    paint();
  }

  function play() {
    const attempt = ++playAttempt;
    intended = tuning = true;
    seekStarted = false;
    mode = 'loading';
    audio.muted = true;
    paint();
    try {
      audio.play().then(sync, (error) => {
        if (attempt !== playAttempt || !intended) return;
        if (error?.name === 'NotAllowedError') stop('error');
        else if (broadcast) nextSource();
      });
    } catch {
      if (broadcast) nextSource();
    }
    watch();
    sync();
  }

  function loadSource(next) {
    clearTimeout(stall);
    stall = undefined;
    audio.muted = true;
    audio.src = candidates[next];
    play();
  }

  function primeAudio() {
    const id = buttons[index].dataset.channel;
    candidates = [new URL('/api/radio/stream/' + id + '?load=' + generation, location.href).href];
    loadSource(0);
  }

  function select(next, start, gesture = false) {
    const token = ++generation;
    ++playAttempt;
    request?.abort();
    clearTimeout(rollover);
    clearTimeout(stall);
    stall = undefined;
    intended = start;
    tuning = start;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    index = next;
    mode = 'loading';
    broadcast = null;
    fixedPosition = undefined;
    candidates = [];
    candidateIndex = 0;
    get('code').textContent = '';
    time();
    paint();
    const id = buttons[index].dataset.channel;
    updateUrl();
    const saved = knownSets.get(id);
    if (intended && saved && saved.observed + (saved.live.durationSec - saved.live.positionSec) * 1000 > Date.now()) {
      broadcast = saved.live;
      observed = saved.observed;
      candidates = playableUrls(broadcast, id);
      loadSource(0);
    } else if (intended && gesture) {
      // Prime Safari's native element inside the click. State will supply the set-pinned source.
      primeAudio();
    }
    const controller = new AbortController();
    request = controller;
    const timer = setTimeout(() => controller.abort(), 12000);
    fetch('/api/radio/state?channel=' + id, { signal: controller.signal, cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then(({ broadcast: live }) => {
        if (token !== generation) return;
        if (!live || !live.setId || !Number.isFinite(live.positionSec) || !(live.durationSec > 0)) {
          throw Error('No schedule');
        }
        const sameSource = broadcast?.setId === live.setId && audio.src === candidates[candidateIndex];
        broadcast = live;
        observed = Date.now();
        knownSets.set(id, { live, observed });
        if (!sameSource) {
          candidates = playableUrls(live, id);
          candidateIndex = 0;
        }
        get('code').textContent = live.shortCode || '';
        try {
          if (navigator.mediaSession && typeof MediaMetadata === 'function') {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: 'ToniVecherRadio',
              artist: copy[language].names[index],
            });
          }
        } catch {}
        if (intended && !sameSource) loadSource(0);
        else if (!intended && mode === 'loading') mode = 'ready';
        time();
        paint();
        rollover = setTimeout(
          () => { if (token === generation) select(index, intended); },
          Math.max(2000, (live.durationSec - live.positionSec) * 1000 + 300)
        );
      })
      .catch(() => {
        if (token === generation) stop('error');
      })
      .finally(() => clearTimeout(timer));
  }

  for (const event of ['loadedmetadata', 'durationchange', 'canplay', 'seeked', 'playing', 'progress']) {
    audio.addEventListener(event, sync);
  }
  for (const event of ['waiting', 'stalled', 'seeking']) {
    audio.addEventListener(event, () => {
      if (intended) {
        mode = 'loading';
        watch();
        paint();
      }
    });
  }
  audio.addEventListener('timeupdate', () => {
    if (intended && !tuning && !audio.seeking && !audio.paused && audio.readyState >= 3) {
      clearTimeout(stall);
      stall = undefined;
      if (mode !== 'playing') {
        mode = 'playing';
        paint();
      }
    }
  });
  audio.addEventListener('error', () => {
    if (intended && audio.error && broadcast) nextSource();
  });
  audio.addEventListener('ended', () => {
    if (intended) select(index, true);
  });
  audio.addEventListener('pause', () => {
    if (intended && !tuning && audio.paused && !audio.ended && !audio.error) stop('paused');
  });

  function listen() {
    if (mode === 'error' || (broadcast && position() >= broadcast.durationSec)) select(index, true, true);
    else if (!broadcast) primeAudio();
    else {
      fixedPosition = undefined;
      loadSource(candidateIndex);
    }
  }

  get('play').onclick = () => {
    if (intended) stop('paused');
    else listen();
  };
  if (navigator.mediaSession) {
    for (const [action, handler] of Object.entries({
      play: listen,
      pause: () => stop('paused'),
      stop: () => stop('paused'),
      previoustrack: () => select((index + buttons.length - 1) % buttons.length, intended),
      nexttrack: () => select((index + 1) % buttons.length, intended),
    })) {
      try { navigator.mediaSession.setActionHandler(action, handler); } catch {}
    }
  }
  get('sound').onclick = () => {
    muted = !muted;
    if (!tuning) audio.muted = muted;
    paint();
  };
  get('language').onclick = () => {
    language = language === 'ru' ? 'en' : 'ru';
    try { localStorage.setItem('radiotv_lang', language); } catch {}
    updateUrl();
    paint();
  };
  buttons.forEach((button, i) => {
    button.onclick = () => {
      if (index !== i || mode === 'error') select(i, intended, true);
    };
  });
  setInterval(time, 1000);
  select(index, false);
})();

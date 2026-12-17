(() => {
  const get = (id) => document.getElementById(id);
  const audio = get('audio');
  const buttons = [...document.querySelectorAll('[data-channel]')];
  const query = new URLSearchParams(location.search);
  const copy = {
    en: {
      names: ['Main', 'Deep', 'DeepTech'],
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
      names: ['Основной', 'Deep', 'DeepTech'],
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
    get('full').href = get('brand').href = '/?lang=' + language;
    get('full').textContent = t.full;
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

  function fail() {
    intended = tuning = false;
    audio.pause();
    mode = 'error';
    paint();
  }
  // Start play() within the click on Safari, then unmute only after the
  // schedule and the media metadata agree on the live position.
  function sync() {
    if (!intended || !tuning || !broadcast || !audio.readyState || audio.seeking) return;
    const target = Math.max(0, Math.min(position(), audio.duration - 0.1));
    if (Math.abs(audio.currentTime - target) > 1.5) {
      audio.currentTime = target;
      return;
    }
    tuning = false;
    audio.muted = muted;
    if (!audio.paused && audio.readyState >= 3) mode = 'playing';
    paint();
  }
  function play() {
    const token = generation;
    intended = tuning = true;
    mode = 'loading';
    audio.muted = true;
    paint();
    audio.play().catch(() => {
      if (token === generation && intended) fail();
    });
    sync();
  }
  function select(next, start) {
    const token = ++generation;
    request?.abort();
    clearTimeout(rollover);
    audio.pause();
    intended = tuning = false;
    index = next;
    mode = 'loading';
    broadcast = null;
    get('code').textContent = '';
    time();
    paint();
    const id = buttons[index].dataset.channel;
    history.replaceState(null, '', '?lang=' + language + '&channel=' + id);
    audio.src = '/api/radio/stream/' + id;
    if (start) play();
    request = new AbortController();
    const timer = setTimeout(() => {
      if (token === generation) request.abort();
    }, 12000);
    fetch('/api/radio/state?channel=' + id, { signal: request.signal, cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then(({ broadcast: live }) => {
        if (token !== generation) return;
        if (!live || !Number.isFinite(live.positionSec) || !(live.durationSec > 0))
          throw Error('No schedule');
        broadcast = live;
        observed = Date.now();
        get('code').textContent = live.shortCode || '';
        if (!intended && mode === 'loading') mode = 'ready';
        time();
        sync();
        paint();
        rollover = setTimeout(
          () => select(index, intended),
          Math.max(2000, (live.durationSec - live.positionSec) * 1000 + 300)
        );
      })
      .catch(() => {
        if (token === generation) fail();
      })
      .finally(() => clearTimeout(timer));
  }
  audio.addEventListener('loadedmetadata', sync);
  audio.addEventListener('seeked', sync);
  audio.addEventListener('playing', () => {
    sync();
    if (intended && !tuning) {
      mode = 'playing';
      paint();
    }
  });
  audio.addEventListener('waiting', () => {
    if (intended) {
      mode = 'loading';
      paint();
    }
  });
  audio.addEventListener('error', () => {
    if (audio.error) fail();
  });
  audio.addEventListener('ended', () => {
    if (intended) select(index, true);
  });
  audio.addEventListener('pause', () => {
    if (intended && audio.paused && !audio.ended && !audio.error) {
      intended = tuning = false;
      mode = 'paused';
      paint();
    }
  });
  get('play').onclick = () => {
    if (intended) {
      intended = tuning = false;
      audio.pause();
      mode = 'paused';
      paint();
    } else if (mode === 'error' || (broadcast && position() >= broadcast.durationSec))
      select(index, true);
    else play();
  };
  get('sound').onclick = () => {
    muted = !muted;
    if (!tuning) audio.muted = muted;
    paint();
  };
  get('language').onclick = () => {
    language = language === 'ru' ? 'en' : 'ru';
    history.replaceState(
      null,
      '',
      '?lang=' + language + '&channel=' + buttons[index].dataset.channel
    );
    paint();
  };
  buttons.forEach((button, i) => {
    button.onclick = () => {
      if (index !== i || mode === 'error') select(i, intended);
    };
  });
  setInterval(time, 1000);
  select(index, false);
})();

import { SyncSnapshot } from '../audio/liveSync';
import { ReactionKind } from '../types/radio';
import { safeStorage } from '../utils/storage';

export type RadioLocale = 'en' | 'ru';

export const LOCALE_STORAGE_KEY = 'radiotv_lang';

let activeLocale: RadioLocale = 'en';

export function resolveInitialLocale(): RadioLocale {
  if (typeof window !== 'undefined') {
    try {
      const urlLang = new URLSearchParams(window.location.search).get('lang')?.toLowerCase();
      if (urlLang === 'en' || urlLang === 'ru') {
        activeLocale = urlLang;
        return urlLang;
      }
    } catch {
      // ignore URL parse issues
    }
    const stored = safeStorage.getItem(LOCALE_STORAGE_KEY)?.toLowerCase();
    if (stored === 'en' || stored === 'ru') {
      activeLocale = stored;
      return stored;
    }
  }
  activeLocale = 'en';
  return 'en';
}

export function getCurrentLocale(): RadioLocale {
  return activeLocale;
}

export function setCurrentLocaleModuleValue(locale: RadioLocale): void {
  activeLocale = locale;
}

const SERVER_ERROR_EN_MAP: Record<string, string> = {
  'Отсутствует идентификатор PoW-челленджа': 'Missing PoW challenge ID.',
  'Некорректный nonce PoW-челленджа': 'Invalid PoW challenge nonce.',
  'Челлендж уже использован, запросите новый': 'Challenge already used. Request a new one.',
  'Челлендж уже использован': 'Challenge already used.',
  'Недействительный формат челленджа': 'Invalid challenge format.',
  'Неверная подпись челленджа': 'Invalid challenge signature.',
  'Время челленджа истекло, обновите подключение': 'Challenge expired. Try again.',
  'PoW-проверка не пройдена': 'Proof-of-Work check failed.',
  'Укажите позывной': 'Enter a callsign.',
  'Позывной должен содержать от 2 до 20 символов': 'Callsign must be 2 to 20 characters.',
  'Допустимы буквы, цифры, дефис, точка и подчеркивание':
    'Allowed characters: letters, digits, "-", ".", and "_".',
  'Слишком часто. Выдержите паузу полторы секунды.':
    'Too fast. Wait 1.5 seconds between actions.',
  'Превышен лимит запросов. Подождите пару секунд.':
    'Rate limit reached. Wait a couple of seconds.',
  'Не дублируйте одно и то же сообщение подряд.':
    'Do not send the same message twice in a row.',
  'Слишком большой размер запроса': 'Request payload is too large.',
  'Некорректный формат JSON': 'Malformed JSON payload.',
  'Аудиопоток временно недоступен': 'Audio stream is temporarily unavailable.',
  'Подготовка аудиопотока не удалась': 'Could not prepare audio stream.',
  'Имя занято или PIN-код не подходит.': 'Callsign is taken or PIN does not match.',
  'Не удалось пройти проверку входа. Попробуйте ещё раз.':
    'Login verification failed. Please try again.',
  'Не удалось проверить вход. Попробуйте ещё раз.':
    'Could not verify sign-in. Please try again.',
  'PIN: 6–16 цифр без повторяющихся или последовательных комбинаций':
    'PIN: 6–16 digits, no repeated or sequential patterns.',
  'Это имя недоступно. Выберите другое или войдите гостем.':
    'That callsign is reserved. Pick another or enter as a guest.',
  'Сессия недействительна': 'Session is invalid.',
  'Сервер завершает работу': 'Server is restarting.',
  'Войдите, чтобы оставить отметку на волне.': 'Sign in to drop a mark on the wave.',
  'Сет не найден': 'Set not found.',
  'Момент не найден': 'Moment not found.',
  'Войдите, чтобы написать в чат.': 'Sign in to post in chat.',
  'Сообщение не может быть пустым': 'Message cannot be empty.',
  'Выберите реакцию из списка.': 'Pick a reaction from the list.',
  'Сообщение не найдено': 'Message not found.',
  'Запрошенный адрес не найден.': 'Requested path was not found.',
  'Не удалось выполнить действие. Попробуйте ещё раз.':
    'Action failed. Please try again.',
};

export function translateApiError(
  rawMessage: string | undefined,
  locale: RadioLocale = activeLocale
): string {
  if (!rawMessage) return '';
  if (locale === 'ru') return rawMessage;
  const trimmed = rawMessage.trim();
  return SERVER_ERROR_EN_MAP[trimmed] || rawMessage;
}

export function localizeSetCode(rawCode: string, locale: RadioLocale = activeLocale): string {
  const cleaned = (rawCode || '').replace('TRANSMISSION // ', '').trim();
  if (!cleaned) return '';
  if (locale === 'en') {
    if (cleaned === 'ЭФИР НЕДОСТУПЕН') return 'OFF AIR';
    return cleaned.replace(/^Эфир\s+/i, 'Set ');
  }
  if (cleaned === 'OFF AIR') return 'ЭФИР НЕДОСТУПЕН';
  return cleaned.replace(/^Set\s+/i, 'Эфир ');
}

export interface ChannelTranslation {
  name: string;
  description: string;
  genreTags: readonly string[];
  portalEyebrow: string;
  portalTitle: string;
}

export const CHANNEL_TRANSLATIONS: Record<
  RadioLocale,
  Record<string, ChannelTranslation>
> = {
  en: {
    'ch-main': {
      name: 'Terrace',
      description: 'Deep-tech and tech with a steady groove.',
      genreTags: ['deep-tech · tech · deep', 'minimal tech', 'steady groove'],
      portalEyebrow: '01 · TERRACE',
      portalTitle: 'TERRACE',
    },
    'ch-deep': {
      name: 'Deep',
      description: 'Deep cuts and warm low end, unhurried.',
      genreTags: ['deep house', 'warm low end', 'dub & deep'],
      portalEyebrow: '02 · DEEP',
      portalTitle: 'DEEP',
    },
    'ch-afterglow': {
      name: 'DeepTech',
      description: 'Late-night deep tech, darker and heavier.',
      genreTags: ['deep tech', 'after midnight', 'heavy groove'],
      portalEyebrow: '03 · DEEP TECH',
      portalTitle: 'DEEP TECH',
    },
  },
  ru: {
    'ch-main': {
      name: 'Terrace',
      description: 'Deep-tech и tech. Ровный ход.',
      genreTags: ['deep-tech · tech · deep', 'minimal tech', 'ровный ход'],
      portalEyebrow: '01 · TERRACE',
      portalTitle: 'TERRACE',
    },
    'ch-deep': {
      name: 'Deep',
      description: 'Deep и мягкий низ. Без суеты.',
      genreTags: ['deep house', 'мягкий низ', 'dub & deep'],
      portalEyebrow: '02 · DEEP',
      portalTitle: 'DEEP',
    },
    'ch-afterglow': {
      name: 'DeepTech',
      description: 'Поздний deep tech. Темнее и плотнее.',
      genreTags: ['deep tech', 'после полуночи', 'плотный грув'],
      portalEyebrow: '03 · DEEP TECH',
      portalTitle: 'DEEP TECH',
    },
  },
};

export const REACTION_LABELS: Record<
  RadioLocale,
  Record<ReactionKind, { label: string; shortLabel: string }>
> = {
  en: {
    fire: { label: 'Fire', shortLabel: 'Fire' },
    hypnotic: { label: 'Hypnotic', shortLabel: 'Hypnotic' },
    subbass: { label: 'Bass', shortLabel: 'Bass' },
    goosebumps: { label: 'Chills', shortLabel: 'Chills' },
    acid: { label: 'Acid', shortLabel: 'Acid' },
    heart: { label: 'Love', shortLabel: 'Love' },
  },
  ru: {
    fire: { label: 'Огонь', shortLabel: 'Огонь' },
    hypnotic: { label: 'Гипноз', shortLabel: 'Гипноз' },
    subbass: { label: 'Бас', shortLabel: 'Бас' },
    goosebumps: { label: 'Мурашки', shortLabel: 'Мурашки' },
    acid: { label: 'Эйсид', shortLabel: 'Эйсид' },
    heart: { label: 'Нравится', shortLabel: 'Нравится' },
  },
};

export const PRESET_TRANSLATIONS: Record<
  RadioLocale,
  Record<string, { name: string; subtitle: string }>
> = {
  en: {
    flat: { name: 'Flat', subtitle: 'Uncolored 0 dB path' },
    giegling_dub: { name: 'Warm Low', subtitle: 'Deep sub, relaxed highs' },
    tresor_bunker: { name: 'Punch', subtitle: 'Tighter kick and percussion' },
    waking_morning: { name: 'Air', subtitle: 'Open top end' },
    nagra_tape: { name: 'Tape', subtitle: 'Gentle drive and density' },
    late_night: { name: 'Night', subtitle: 'Softer peaks for late hours' },
  },
  ru: {
    flat: { name: 'Ровно', subtitle: 'Без правок' },
    giegling_dub: { name: 'Мягкий низ', subtitle: 'Глубокий бас, спокойный верх' },
    tresor_bunker: { name: 'Плотнее', subtitle: 'Упор на бочку и перкуссию' },
    waking_morning: { name: 'Светлее', subtitle: 'Приоткрыть высокие' },
    nagra_tape: { name: 'Плёнка', subtitle: 'Лёгкий перегруз и плотность' },
    late_night: { name: 'Ночь', subtitle: 'Потише на пиках' },
  },
};

export const UI_STRINGS = {
  en: {
    pageTitle: 'ToniVecherRadio · Car 4:20 — Live Deep-Tech & Deep House Radio',
    metaDescription:
      'Listen to ToniVecherRadio 24/7 across Terrace, Deep, and DeepTech channels. Blind deep-tech and deep house sets with a 10-band DSP EQ, waveform markers, and chat.',
    carTag: 'Car 4:20',
    startupCrash: 'Could not open the radio. Reload the page and try again.',
    retryLoad: 'Retry loading',
    retryShort: 'Retry',
    langSwitchAria: 'Interface language',

    boot: {
      title: 'CAR 4:20',
      stop: 'Disable animation',
      resume: 'Enable animation',
      hide: 'Hide controls',
      show: 'Show controls',
      cancel: 'Cancel',
      rewind: 'Start over',
      skip: 'Skip to player',
      openDoors: 'OPEN DOORS',
      loadingPct: (pct: number) => `LOADING ${pct}%`,
      subReady: 'Click here or scroll down',
      subLoading: 'Getting the live stream and the panorama ready.',
      firstWait: 'The first visit takes a little longer while the 3D scene loads.',
      lite: 'Lite version',
      tapAudio: 'Tap to start audio',
      reduced: 'Some visuals are unavailable',
      interrupted: 'Loading interrupted',
      parts: {
        fonts: 'Fonts', poster: 'City lights', doors: 'Carriage', scene: '3D panorama',
        sky: 'Sky', bridge: 'Bridge', train: 'Train dancers', party: 'Party deck',
        frame: 'First frame', video: 'Studio video',
        frames: (n: number, total: number) => `Carriage · ${n} / ${total}`,
      },
      tagline: 'Your stop. Doors open.',
      readinessAria: 'Radio readiness',
      resVisuals: 'Visuals',
      resBroadcast: 'Stream',
      resAudio: 'Audio',
      enterSound: 'Enter with sound ↗',
      enterMuted: 'Enter muted',
      wakeAudio: 'Tap to wake audio',
      preparingPct: (pct: number) => `Preparing car · ${pct}%`,
      entryError: 'Click "Enter with sound" or "Enter muted".',
    },

    waves: {
      name: 'Waves',
      auto: 'Auto',
      automatic: 'Open waves after 12 seconds of inactivity',
      enter: 'Open interactive waves',
      back: 'Player',
      full: 'Full screen',
      shrink: 'Exit full screen',
      hint: 'Press and drag to lift a wave',
      keys: 'Use the arrow keys to steer, Space to send a wave and Escape to return.',
    },

    player: {
      expand: (name: string) => `Expand ${name}`,
      collapse: (name: string) => `Collapse ${name}`,
      focus: 'Focus on the record',
      intro: 'station details',
      marks: 'Reactions and comments',
      profiles: 'Presets',
      bands: 'Frequency bands',
      effects: 'Effects',
      navigation: 'navigation',
      dock: 'mini player',
    },

    header: {
      channelsAria: 'Broadcast channels',
      channelsUnavailable: 'Channels unavailable',
      channelsLoading: 'Loading channels...',
      navSound: 'Sound',
      navChannels: 'Channels',
      navCar: 'Car',
      expandAria: 'Show radio controls',
    },

    background: {
      videoSlow: 'Background video is taking too long to load, please try again.',
      bgFailed: 'Could not load the background visual, please try again.',
      videoFailed: 'Could not open the background video, please try again.',
      retryVideo: 'Retry video load',
      staticBg: 'Static background',
      playVideo: 'Enable video',
      loadingVideo: 'Loading video',
      pauseVideo: 'Pause video',
      btnRetry: 'Retry',
      btnBg: 'Video',
    },

    motion: {
      paused: 'Background motion paused',
      toggleOffAria: 'Disable background tilt',
      toggleOnAria: 'Enable background tilt',
      btnTilt: 'Tilt',
      sensor: {
        gesture: 'Click "Enter" to allow motion tilt',
        off: 'Tilt is off',
        requesting: 'Requesting motion sensor access',
        waiting: 'Waiting for sensor data',
        on: 'Background responds to tilt',
        denied: 'Motion access denied in browser settings.',
        unavailable: 'Motion sensors unavailable. Scroll parallax stays active.',
      },
    },

    hero: {
      sectionAria: 'Live broadcast and interactive waveform',
      liveOnAir: 'Live on air',
      connecting: 'Connecting to stream',
      lead: 'Three channels, no tracklists. Hit play and drop markers on the set.',
      playAria: 'Listen live',
      pauseAria: 'Pause broadcast',
      playLabel: 'Listen live',
      pauseLabel: 'Pause',
      resyncTitle: 'Jump back to live broadcast',
      resyncLabel: 'Back to live',
      volumeAria: 'Broadcast volume',
    },

    waveform: {
      sectionAria: 'Broadcast waveform and timestamped reactions',
      eyebrow: 'Broadcast wave',
      marksCount: (count: number) => `${count} ${count === 1 ? 'mark' : 'marks'}`,
      pinnedLabel: (time: string) => `Pinned ${time} ×`,
      sliderAria: 'Audio waveform timeline for dropping marks',
      empty: 'Waveform is not ready yet',
      playheadNow: (time: string) => `Now ${time}`,
      whisperFallback: 'Dropped a reaction',
      likeLabel: 'Like',
      idleHint: 'Click anywhere on the wave to drop a timestamped mark.',
      reactionsGroupAria: 'Quick reactions for this moment',
      reactionAtTitle: (label: string, time: string) => `${label} at ${time}`,
      commentAria: 'Comment on this moment',
      commentPlaceholder: 'Note on this moment...',
      submitMark: 'Mark',
      saveFailed: 'Could not save mark.',
    },

    dsp: {
      sectionAria: 'Sound shaping',
      panelAria: '10-band equalizer and sound profiles',
      eyebrow: 'Equalizer',
      heading: 'Sound',
      bypassedCaption: 'Direct stream, equalizer bypassed',
      profilePrefix: 'Profile:',
      customCurveCaption: 'Custom curve · ±2 dB range',
      customPresetSubtitle: 'Custom equalizer profile',
      bypassOff: 'Bypassed',
      bypassOn: 'EQ active',
      resetIdle: 'Reset',
      resetHolding: 'Hold...',
      resetDone: 'Reset',
      resetTitle: 'Press and hold or double-click to flatten equalizer',
      presetsGroupAria: 'Sound profiles',
      addProfile: '+ Save profile',
      profilePlaceholder: 'Profile name',
      save: 'Save',
      cancel: 'Cancel',
      fadersAria: '10 equalizer frequency bands',
      bandAria: (label: string) => `${label} Hz band`,
      bandTitle: 'Drag to adjust. Double-click to zero this band.',
      spectrumHead: 'Spectrum · 32 Hz - 16 kHz',
      macros: {
        subBass: { label: 'Bass', detail: 'Low frequencies' },
        warmthDrive: { label: 'Warmth', detail: 'Gentle saturation' },
        airPresence: { label: 'Air', detail: 'High frequencies' },
        compGlue: { label: 'Compression', detail: 'Steadier dynamics' },
      },
    },

    lounge: {
      sectionAria: 'Channel selector',
      eyebrow: 'Channels',
      heading: 'Three waves',
      sub: 'Switch channels freely. Your EQ stays locked.',
      groupAria: 'Broadcast channels',
      selectedAction: 'On air',
      listenAction: 'Tune in ↗',
      portalAria: (title: string) => `Switching to ${title}`,
      noteTitle: 'No tracklists',
      noteBody: 'ID3 tags are stripped on the server. Hear a moment you like, mark it on the wave.',
      noteSecret: 'Car 4:20 · sound only, zero ID3',
      noteHideTitle: 'Hide broadcast note',
      noteRevealTitle: 'Click to clear the veil',
    },

    chat: {
      panelAria: 'Live broadcast chat',
      eyebrow: 'In the car',
      heading: 'Chat',
      connections: (count: number) => `Connections: ${count}`,
      editProfileTitle: 'Switch callsign',
      signIn: 'Sign in',
      empty: 'Quiet in the car. Say something or just listen.',
      addReaction: '+ React',
      setPrefix: 'Set:',
      nowPrefix: 'Now:',
      inputAria: 'Chat message',
      inputPlaceholder: 'Write to chat...',
      sending: 'Sending...',
      send: 'Send',
      sendFailed: 'Could not send message.',
      reactFailed: 'Could not save reaction.',
    },

    dock: {
      aria: 'Floating mini player',
      pauseAria: 'Pause broadcast',
      playAria: 'Listen live',
      fallbackChannel: 'Live',
      mark: 'Mark',
      top: 'Top ↑',
      markFailed: 'Could not drop mark.',
    },

    auth: {
      dialogAria: 'Sign in to ToniVecherRadio',
      title: 'Who is tuning in?',
      closeAria: 'Close sign-in dialog',
      desc: 'Pick a callsign and a 6-16 digit PIN to keep it across sessions, or jump in as a guest.',
      callsignLabel: 'Callsign',
      callsignPlaceholder: 'Callsign',
      pinLabel: 'PIN · 6-16 digits',
      pinPlaceholder: 'PIN for returning sign-in',
      colorLabel: 'Marker color',
      colorAria: (hex: string) => `Color ${hex}`,
      statusConnecting: 'Connecting...',
      statusVerifying: 'Solving verification...',
      statusFinishing: 'Signing in...',
      authFailed: 'Authentication failed.',
      networkFailed: 'Could not sign in right now, check your connection and try again.',
      shortCallsign: 'Enter at least 2 characters.',
      signingIn: 'Signing in...',
      submit: 'Sign in',
      guestBtn: 'Continue as guest',
    },

    errors: {
      invalidPayload: 'Server returned invalid broadcast data. Try again.',
      offAir: 'Broadcast is currently off air. Try again shortly.',
      guestFallback: 'Guest',
      sessionExpired: 'Session expired. Sign in again and retry.',
      sessionCheckFailed: 'Could not verify session. Try again shortly.',
      guestStartFailed: 'Could not start guest session.',
      signInFailed: 'Could not sign in.',
      actionInFlight: 'Action is already being sent.',
      actionFailed: 'Could not save action. Try again shortly.',
      connectionLost: 'Connection lost. Check your network and try again.',
      stateUnreachable: 'Could not reach broadcast server. Check your network and try again.',
      stateHttp: (status: number) => `Broadcast request failed (HTTP ${status}). Try again.`,
      stateTimeout: 'Broadcast timed out. Try again.',
      audioLoadFailed: 'Could not load audio stream. Check your network and try again.',
      mediaArtistFallback: 'Live broadcast',
    },
  },

  ru: {
    pageTitle: 'ToniVecherRadio · Вагон 4:20 — Deep-Tech и Deep House радио 24/7',
    metaDescription:
      'Слушай ToniVecherRadio 24/7: три канала Terrace, Deep и DeepTech без треклистов, 10-полосный DSP-эквалайзер, отметки на волне и живой чат.',
    carTag: 'Вагон 4:20',
    startupCrash: 'Не удалось открыть радио. Попробуйте загрузить страницу ещё раз.',
    retryLoad: 'Повторить загрузку',
    retryShort: 'Повторить',
    langSwitchAria: 'Язык интерфейса',

    boot: {
      title: 'ВАГОН 4:20',
      stop: 'Отключить анимацию',
      resume: 'Включить анимацию',
      hide: 'Скрыть управление',
      show: 'Показать управление',
      cancel: 'Отменить',
      rewind: 'Сначала',
      skip: 'К плееру',
      openDoors: 'ОТКРЫТЬ ДВЕРИ',
      loadingPct: (pct: number) => `ЗАГРУЗКА ${pct}%`,
      subReady: 'Нажми сюда или листай вниз',
      subLoading: 'Готовим панораму и эфир.',
      firstWait: 'Первый запуск займёт чуть больше времени. Загружаем 3D-сцену.',
      lite: 'Лайт-версия',
      tapAudio: 'Нажмите, чтобы включить звук',
      reduced: 'Часть графики недоступна',
      interrupted: 'Загрузка прервалась',
      parts: {
        fonts: 'Шрифты', poster: 'Город за окном', doors: 'Вагон', scene: '3D-панорама',
        sky: 'Небо', bridge: 'Мост', train: 'Танцовщицы', party: 'Танцпол на лайнере',
        frame: 'Первый кадр', video: 'Видео студии',
        frames: (n: number, total: number) => `Вагон · ${n} / ${total}`,
      },
      tagline: 'Твоя остановка. Двери открыты.',
      readinessAria: 'Готовность радио',
      resVisuals: 'Оформление',
      resBroadcast: 'Эфир',
      resAudio: 'Звук',
      enterSound: 'Войти со звуком ↗',
      enterMuted: 'Войти без звука',
      wakeAudio: 'Нажми, чтобы разбудить звук',
      preparingPct: (pct: number) => `Готовим вагон · ${pct}%`,
      entryError: 'Жми «Войти со звуком» или «Войти без звука».',
    },

    waves: {
      name: 'Волны',
      auto: 'Авто',
      automatic: 'Включать волны через 12 секунд бездействия',
      enter: 'Открыть волны',
      back: 'К плееру',
      full: 'На весь экран',
      shrink: 'Выйти из полноэкранного режима',
      hint: 'Нажми и веди, чтобы поднять волну',
      keys: 'Стрелки меняют направление, пробел запускает волну, Escape возвращает к плееру.',
    },

    player: {
      expand: (name: string) => `Развернуть "${name}"`,
      collapse: (name: string) => `Свернуть "${name}"`,
      focus: 'Развернуть пластинку',
      intro: 'Об эфире',
      marks: 'Реакции и комментарии',
      profiles: 'Профили',
      bands: 'Полосы частот',
      effects: 'Эффекты',
      navigation: 'Навигация',
      dock: 'Мини-плеер',
    },

    header: {
      channelsAria: 'Каналы радиоэфира',
      channelsUnavailable: 'Каналы недоступны',
      channelsLoading: 'Загружаем каналы…',
      navSound: 'Звук',
      navChannels: 'Каналы',
      navCar: 'Вагон',
      expandAria: 'Показать управление радио',
    },

    background: {
      videoSlow: 'Видео загружается слишком долго. Попробуйте ещё раз.',
      bgFailed: 'Не удалось загрузить фон. Попробуйте ещё раз.',
      videoFailed: 'Не удалось открыть видео. Попробуйте ещё раз.',
      retryVideo: 'Повторить загрузку видео',
      staticBg: 'Статичный фон',
      playVideo: 'Включить видео',
      loadingVideo: 'Загружаем видео',
      pauseVideo: 'Остановить видео',
      btnRetry: 'Повторить',
      btnBg: 'Фон',
    },

    motion: {
      paused: 'Движение фона приостановлено',
      toggleOffAria: 'Выключить наклон фона',
      toggleOnAria: 'Включить наклон фона',
      btnTilt: 'Наклон',
      sensor: {
        gesture: 'Нажмите «Войти», чтобы разрешить движение фона',
        off: 'Наклон выключен',
        requesting: 'Запрашиваем доступ к движению',
        waiting: 'Ждём данные датчиков',
        on: 'Фон реагирует на наклон',
        denied: 'Доступ к движению запрещён. Проверьте настройки браузера.',
        unavailable: 'Датчики движения недоступны. Параллакс при прокрутке работает.',
      },
    },

    hero: {
      sectionAria: 'Прямой эфир и интерактивная аудиоволна',
      liveOnAir: 'Прямой эфир',
      connecting: 'Подключаемся к эфиру',
      lead: 'Три канала без треклистов. Жми плэй, кидай отметки в сет.',
      playAria: 'Слушать радио',
      pauseAria: 'Пауза эфира',
      playLabel: 'Слушать радио',
      pauseLabel: 'Пауза',
      resyncTitle: 'Вернуться к текущему моменту эфира',
      resyncLabel: 'К эфиру',
      volumeAria: 'Громкость эфира',
    },

    waveform: {
      sectionAria: 'Аудиоволна эфира и реакции на моменты',
      eyebrow: 'Волна эфира',
      marksCount: (count: number) => `${count} отметок`,
      pinnedLabel: (time: string) => `Выбрано ${time} ×`,
      sliderAria: 'Таймлайн аудиоволны для размещения реакций',
      empty: 'Волна пока недоступна',
      playheadNow: (time: string) => `Сейчас ${time}`,
      whisperFallback: 'Оставил реакцию',
      likeLabel: 'Нравится',
      idleHint: 'Ткни в любое место волны, чтобы поставить метку.',
      reactionsGroupAria: 'Быстрые реакции на момент сета',
      reactionAtTitle: (label: string, time: string) => `${label} на ${time}`,
      commentAria: 'Комментарий к моменту',
      commentPlaceholder: 'Комментарий к моменту…',
      submitMark: 'Отметить',
      saveFailed: 'Не удалось сохранить отметку.',
    },

    dsp: {
      sectionAria: 'Настройка звука',
      panelAria: '10-полосный эквалайзер и пресеты звучания',
      eyebrow: 'Эквалайзер',
      heading: 'Звук',
      bypassedCaption: 'Чистый поток, эквалайзер выключен',
      profilePrefix: 'Профиль:',
      customCurveCaption: 'Своя кривая · диапазон ±2 дБ',
      customPresetSubtitle: 'Пользовательский профиль эквалайзера',
      bypassOff: 'Без обработки',
      bypassOn: 'Обработка включена',
      resetIdle: 'Сбросить',
      resetHolding: 'Держите…',
      resetDone: 'Сброшено',
      resetTitle: 'Зажмите или нажмите дважды для сброса настроек эквалайзера',
      presetsGroupAria: 'Профили звука',
      addProfile: '+ Свой профиль',
      profilePlaceholder: 'Название профиля',
      save: 'Сохранить',
      cancel: 'Отмена',
      fadersAria: '10 частотных полос эквалайзера',
      bandAria: (label: string) => `Частота ${label} Гц`,
      bandTitle: 'Перетащите для настройки. Двойной щелчок сбрасывает полосу.',
      spectrumHead: 'Спектр · 32 Гц – 16 кГц',
      macros: {
        subBass: { label: 'Бас', detail: 'Низкие частоты' },
        warmthDrive: { label: 'Теплота', detail: 'Мягкая сатурация' },
        airPresence: { label: 'Воздух', detail: 'Высокие частоты' },
        compGlue: { label: 'Компрессия', detail: 'Ровнее по громкости' },
      },
    },

    lounge: {
      sectionAria: 'Выбор канала',
      eyebrow: 'Каналы',
      heading: 'Три волны',
      sub: 'Прыгай между каналами, эквалайзер не слетит.',
      groupAria: 'Каналы эфира',
      selectedAction: 'Выбран',
      listenAction: 'Слушать ↗',
      portalAria: (title: string) => `Переход на канал ${title}`,
      noteTitle: 'Без названий треков',
      noteBody: 'Теги вырезаны. Зашёл момент, ставь метку на таймлайне.',
      noteSecret: 'Вагон 4:20 · только звук, никаких ID3',
      noteHideTitle: 'Скрыть эфирную заметку',
      noteRevealTitle: 'Нажмите, чтобы рассеять завесу',
    },

    chat: {
      panelAria: 'Живой чат радиоэфира',
      eyebrow: 'В вагоне',
      heading: 'Чат',
      connections: (count: number) => `Подключения: ${count}`,
      editProfileTitle: 'Изменить профиль',
      signIn: 'Войти',
      empty: 'В чате тихо. Напиши что-нибудь или просто слушай.',
      addReaction: '+ Реакция',
      setPrefix: 'Сет:',
      nowPrefix: 'Сейчас:',
      inputAria: 'Сообщение в чат',
      inputPlaceholder: 'Написать в чат…',
      sending: 'Отправляем…',
      send: 'Отправить',
      sendFailed: 'Не удалось отправить сообщение.',
      reactFailed: 'Не удалось сохранить отклик.',
    },

    dock: {
      aria: 'Плавающий мини-плеер эфира',
      pauseAria: 'Пауза эфира',
      playAria: 'Слушать прямой эфир',
      fallbackChannel: 'Эфир',
      mark: 'Отметить',
      top: 'Наверх ↑',
      markFailed: 'Не удалось оставить отметку.',
    },

    auth: {
      dialogAria: 'Вход в ToniVecherRadio',
      title: 'Кто в эфире?',
      closeAria: 'Закрыть окно входа',
      desc: 'Придумай позывной и PIN (6–16 цифр), чтобы закрепить его за собой. Или просто заходи гостем.',
      callsignLabel: 'Позывной',
      callsignPlaceholder: 'Позывной',
      pinLabel: 'PIN-код · 6–16 цифр',
      pinPlaceholder: 'PIN-код для повторного входа',
      colorLabel: 'Цвет отметок',
      colorAria: (hex: string) => `Цвет ${hex}`,
      statusConnecting: 'Подключаемся…',
      statusVerifying: 'Проверяем вход…',
      statusFinishing: 'Завершаем вход…',
      authFailed: 'Не удалось пройти авторизацию',
      networkFailed: 'Не удалось войти. Проверьте соединение и попробуйте ещё раз.',
      shortCallsign: 'Введите имя от 2 символов',
      signingIn: 'Входим…',
      submit: 'Войти',
      guestBtn: 'Продолжить гостем',
    },

    errors: {
      invalidPayload: 'Сервер вернул некорректные данные эфира. Повторите попытку.',
      offAir: 'Эфир пока недоступен. Попробуйте ещё раз позже.',
      guestFallback: 'Гость',
      sessionExpired: 'Сессия истекла. Войдите снова и повторите действие.',
      sessionCheckFailed: 'Не удалось проверить сессию. Повторите позже.',
      guestStartFailed: 'Не удалось начать гостевой вход.',
      signInFailed: 'Не удалось войти.',
      actionInFlight: 'Действие уже отправляется.',
      actionFailed: 'Действие не сохранено. Повторите позже.',
      connectionLost: 'Нет связи с сервером. Проверьте соединение и повторите.',
      stateUnreachable: 'Не удалось связаться с эфиром. Проверьте соединение и повторите.',
      stateHttp: (status: number) => `Не удалось получить эфир (HTTP ${status}). Повторите попытку.`,
      stateTimeout: 'Эфир не ответил вовремя. Повторите попытку.',
      audioLoadFailed: 'Не удалось загрузить звук. Проверьте соединение и повторите.',
      mediaArtistFallback: 'Прямой эфир',
    },
  },
} as const;

export function describeLocalizedSync(
  snap: SyncSnapshot,
  isPlaying: boolean,
  audioBlocked: boolean,
  locale: RadioLocale = activeLocale
): {
  label: string;
  announce: string;
  tone: 'idle' | 'ok' | 'drift' | 'resync' | 'blocked';
} {
  if (locale === 'en') {
    if (audioBlocked) {
      return {
        label: 'Press "Listen live"',
        announce: 'Press "Listen live" to start audio',
        tone: 'blocked',
      };
    }
    if (!isPlaying) {
      return {
        label: 'Paused',
        announce: 'Playback paused',
        tone: 'idle',
      };
    }
    switch (snap.state) {
      case 'in-sync':
        return {
          label: 'Live in sync',
          announce: 'Locked to live broadcast',
          tone: 'ok',
        };
      case 'compensating':
        return {
          label: 'Locking phase',
          announce: 'Adjusting playback phase',
          tone: 'drift',
        };
      case 'resync':
        return {
          label: 'Catching up',
          announce: 'Returning to live broadcast',
          tone: 'resync',
        };
      default:
        return {
          label: 'Connecting',
          announce: 'Connecting to broadcast',
          tone: 'idle',
        };
    }
  }

  if (audioBlocked) {
    return {
      label: 'Нажмите «Слушать радио»',
      announce: 'Для запуска звука нажмите «Слушать радио»',
      tone: 'blocked',
    };
  }
  if (!isPlaying) {
    return {
      label: 'На паузе',
      announce: 'Ожидание',
      tone: 'idle',
    };
  }
  switch (snap.state) {
    case 'in-sync':
      return {
        label: 'В прямом эфире',
        announce: 'Синхронизация с эфиром',
        tone: 'ok',
      };
    case 'compensating':
      return {
        label: 'Подстраиваем эфир',
        announce: 'Подстраиваем воспроизведение',
        tone: 'drift',
      };
    case 'resync':
      return {
        label: 'Возвращаемся в эфир',
        announce: 'Возврат в живой эфир',
        tone: 'resync',
      };
    default:
      return {
        label: 'Подключаемся',
        announce: 'Подключаемся к эфиру',
        tone: 'idle',
      };
  }
}

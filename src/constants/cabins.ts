import { cabinTones } from './cabinTones.ts';

const copy = (ru: string, en: string) => ({ ru, en });
export type Copy = ReturnType<typeof copy>;
export type Category = 'network' | 'payment' | 'hosting' | 'mobile' | 'crypto' | 'ai';

function service(
  name: string,
  enName: string,
  category: Category,
  shortRole: Copy,
  ruPaymentInfo: Copy,
  benefit: Copy
) {
  return { name, label: copy(name, enName), category, shortRole, ruPaymentInfo, benefit };
}

const services = {
  tonivpn: service(
    'TONIVPN VLESS',
    'TONIVPN VLESS',
    'network',
    copy('Системный туннель для браузера и терминала', 'System tunnel for browser and terminal'),
    copy('Оплата в рублях в Telegram-боте', 'RUB payment inside the Telegram bot'),
    copy('Постоянная страна выхода без заспамленных подсетей', 'Fixed exit country without flagged subnets')
  ),
  'sms-verify': service(
    'Личная eSIM + SMS',
    'Personal eSIM + SMS',
    'mobile',
    copy('Долгосрочный зарубежный номер под входящие коды', 'Long-term foreign mobile line for SMS codes'),
    copy('Пополнение картой или USDT', 'Top up via virtual card or USDT'),
    copy('Номер остаётся за вами для повторного входа', 'Keep the number for future recovery codes')
  ),
  'virtual-card': service(
    'Виртуальная Visa 3DS',
    'Virtual Visa 3DS',
    'payment',
    copy('Пополняемая зарубежная карта для автосписаний', 'Reloadable foreign card for recurring billing'),
    copy('Пополнение в рублях по СБП', 'Top up in RUB via SBP'),
    copy('Проходит проверку BIN и ежемесячное продление 20 $', 'Passes BIN checks and $20 monthly renewals')
  ),
  'crypto-exchange': service(
    'Шлюз USDC P2P',
    'USDC P2P Rail',
    'crypto',
    copy('Покупка USDC и USDT через P2P под баланс API', 'Buy USDC and USDT via P2P for API credits'),
    copy('Перевод с карты внутри P2P-ордера', 'Bank transfer inside an escrowed P2P order'),
    copy('Пополнение токенов без привязки банковской карты', 'Fund API credits without linking a bank card')
  ),
  'llm-api': service(
    'OpenRouter API',
    'OpenRouter API',
    'ai',
    copy('Резервный API-ключ к моделям без недельных квот', 'Backup API gateway across frontier models'),
    copy('Оплата баланса в USDC или зарубежной картой', 'Top up balance with USDC or a foreign card'),
    copy('Работа агента без пауз при исчерпании лимита подписки', 'Keep coding when subscription rate limits hit')
  ),
  suno: service(
    'Suno',
    'Suno',
    'ai',
    copy('Генерация аранжировки и структуры трека', 'Track arrangement and full song generation'),
    copy('Оплата зарубежной виртуальной картой', 'Pay with a reloadable foreign virtual card'),
    copy('Коммерческие права на тарифах Pro и Premier', 'Commercial rights on Pro and Premier plans')
  ),
  elevenlabs: service(
    'ElevenLabs',
    'ElevenLabs',
    'ai',
    copy('Вокальные дорожки, озвучка и дубляж', 'Vocal stems, voice synthesis and dubbing'),
    copy('Оплата зарубежной виртуальной картой', 'Pay with a reloadable foreign virtual card'),
    copy('Чистый экспорт отдельной голосовой дорожки', 'Clean isolated vocal stem export')
  ),
  'music-distro': service(
    'DistroKid',
    'DistroKid',
    'ai',
    copy('Дистрибуция релизов на Spotify и Apple Music', 'Release distribution to Spotify and Apple Music'),
    copy('Оплата зарубежной картой, вывод через валютный контур', 'Pay by foreign card with international payouts'),
    copy('Единая отгрузка WAV на мировые площадки', 'Single WAV upload across global streaming stores')
  ),
  'eu-vps': service(
    'VPS Нидерланды',
    'Netherlands VPS',
    'hosting',
    copy('Выделенный сервер в Нидерландах или Германии', 'Dedicated VPS in the Netherlands or Germany'),
    copy('Оплата в рублях через СБП и карты МИР', 'Pay in RUB via SBP and MIR cards'),
    copy('Чистый статический IPv4 под свой узел или Docker', 'Clean static IPv4 for a private node or Docker')
  ),
  'domain-reg': service(
    'Регистратор доменов',
    'Domain Registrar',
    'hosting',
    copy('Личный домен и управление DNS-записями', 'Custom domain registration and DNS control'),
    copy('Оплата по СБП или российской картой', 'Pay via SBP or domestic bank card'),
    copy('Полноценный TLS-сертификат для вебхуков и узла', 'Valid TLS certificates for webhooks and nodes')
  ),
  'travel-esim': service(
    'Тревел-eSIM',
    'Travel eSIM',
    'mobile',
    copy('Мобильный интернет в 150+ странах с посадки', 'Mobile data in 150+ countries on landing'),
    copy('Зарубежная карта или криптовалюта', 'Foreign virtual card or crypto'),
    copy('Подключение пакета трафика до вылета', 'Activate destination data before departure')
  ),
  'antidetect-proxy': service(
    'Резидентские прокси',
    'Residential Proxy',
    'network',
    copy('Чистый региональный профиль под целевую страну', 'Clean regional IP profile for target markets'),
    copy('Криптовалюта или зарубежная карта', 'Crypto or foreign virtual card'),
    copy('Публикация роликов на западную витрину без теневых меток', 'Publish to global feeds with accurate geolocation')
  ),
  heygen: service(
    'HeyGen',
    'HeyGen',
    'ai',
    copy('Цифровой видеоаватар и синхронизация губ', 'Digital video avatar and accurate lip sync'),
    copy('Оплата зарубежной виртуальной картой', 'Pay with a reloadable foreign virtual card'),
    copy('Локализация видео без повторной съёмки', 'Localize video takes without reshooting')
  ),
  'web-scraper': service(
    'Firecrawl',
    'Firecrawl',
    'ai',
    copy('Парсинг сайтов в чистый Markdown для агентов', 'Convert live web pages into clean Markdown'),
    copy('Оплата зарубежной картой по API-тарифу', 'Pay by foreign virtual card'),
    copy('Готовый поток структурированных данных в n8n', 'Structured page extraction for n8n workflows')
  ),
};

export type ServiceSlug = keyof typeof services;
export interface Service {
  slug: ServiceSlug;
  name: string;
  label: Copy;
  category: Category;
  shortRole: Copy;
  ruPaymentInfo: Copy;
  benefit: Copy;
  promoCode: string | null;
  usedInCabins: number[];
}
export interface CabinTerminalTab {
  id: string;
  label: Copy;
  code: string;
}
export interface CabinStep {
  title: Copy;
  summary?: Copy;
  spoilerLabel?: Copy;
  body: Copy;
  services: ServiceSlug[];
  note?: Copy;
  snippets?: { title: Copy; code: string }[];
  terminalTabs?: CabinTerminalTab[];
}
interface Guide {
  title: Copy;
  markerTitle: Copy;
  markerRibbon: Copy;
  eyebrow?: Copy;
  headline?: Copy;
  result: Copy;
  prototypeReady?: boolean;
  steps: CabinStep[];
}

export const ORBITAL_CALLOUT = {
  ribbon: copy(
    'СОСТАВ 04:20  ·  СЕМЬ ВАГОНОВ НА МОСТУ  ·  СХЕМЫ НА СТЁКЛАХ  ·  ',
    'CONSIST 04:20  ·  SEVEN BRIDGE COACHES  ·  GLASS TOUCHPANELS  ·  '
  ),
  phrase: copy(
    'Догони поезд: на стёклах семи кабин открыты рабочие схемы',
    'Catch the train: working blueprints live on seven cabin windows'
  ),
  action: copy('К составу', 'View train'),
};

const guides: Guide[] = [
  {
    title: copy('КОДЕКС В ТЕРМИНАЛЕ', 'CODEX IN TERMINAL'),
    markerTitle: copy('КОДЕКС В ТЕРМИНАЛЕ', 'CODEX IN TERMINAL'),
    markerRibbon: copy(
      'CHATGPT PLUS  ·  CODEX CLI  ·  VLESS И 3DS  ·  ',
      'CHATGPT PLUS  ·  CODEX CLI  ·  VLESS & 3DS  ·  '
    ),
    headline: copy('КОДЕКС В ТЕРМИНАЛЕ', 'CODEX IN TERMINAL'),
    result: copy(
      'Рабочая связка ChatGPT Plus и консольного агента Codex на Mac и Windows.',
      'Working ChatGPT Plus and terminal Codex CLI setup on Mac and Windows.'
    ),
    prototypeReady: true,
    steps: [
      {
        title: copy('ТУННЕЛЬ СВЯЗИ', 'NETWORK TUNNEL'),
        spoilerLabel: copy('Схема маршрута', 'Route setup'),
        body: copy(
          'Антифрод блокирует не сам VPN, а заспамленные бесплатные подсети и разную страну выхода в браузере и консоли. Закрепите один узел в Нидерландах или Германии на уровне системы либо роутера. Перед входом проверьте в терминале командой curl ifconfig.me, что консольные запросы идут через выбранный IPv4.',
          'Fraud checks block noisy free subnets and country mismatches between browser and shell rather than VPN tunnels themselves. Pin one Dutch or German exit node at the OS or router level. Run curl ifconfig.me in your terminal first to verify shell traffic uses that exact IPv4.'
        ),
        services: ['tonivpn', 'eu-vps'],
      },
      {
        title: copy('ЛИНИЯ И ПОЧТА', 'LINE & MAIL'),
        spoilerLabel: copy('Правила номера', 'Number rules'),
        body: copy(
          'Создавайте аккаунт на почту в международной зоне (.com, .me, .net) при уже поднятом туннеле. Не берите одноразовый номер на 15 минут: при сбросе сессии на новом ноутбуке повторный SMS-код уйдёт на мёртвую линию, и оплаченный тариф окажется заперт. Держите свою зарубежную eSIM с входящими SMS и сразу включите двухфакторный код через приложение.',
          'Create your account with an international email (.com, .me, .net) while the tunnel is active. Skip 15-minute burner numbers: when a session resets on a new machine, verification texts go back to that dead line and lock your paid plan. Keep a personal foreign eSIM with inbound SMS and enable TOTP 2FA immediately.'
        ),
        services: ['sms-verify'],
      },
      {
        title: copy('КАРТА 3D SECURE', '3D SECURE CARD'),
        spoilerLabel: copy('Индекс и холд', 'ZIP & hold'),
        body: copy(
          'Подписка ChatGPT Plus (20 $/мес) требует пополняемую карту с зарубежным BIN и поддержкой рекуррентных списаний. Разовые предоплаченные карты платёжный шлюз отклоняет. Держите на балансе 23..25 $ под проверочный холд, а для американского BIN указывайте индекс безналогового штата: Delaware 19801 или Oregon 97201.',
          'ChatGPT Plus ($20/mo) requires a reloadable foreign BIN card that supports recurring charges; single-use prepaid cards fail checkout. Load $23 to $25 to cover the authorization hold, and pair US BIN cards with a tax-free billing ZIP such as Delaware 19801 or Oregon 97201.'
        ),
        services: ['virtual-card'],
      },
      {
        title: copy('АГЕНТ CODEX CLI', 'CODEX CLI AGENT'),
        spoilerLabel: copy('Команды и конфиг', 'CLI & config'),
        body: copy(
          'Консольный агент ставится на Node.js 22+ и входит через активную подписку ChatGPT Plus без отдельной оплаты токенов. На дни плотной нагрузки подключите в профиль резервный ключ OpenRouter с балансом в USDC.',
          'The CLI agent runs on Node.js 22+ and signs in directly through an active ChatGPT Plus subscription with no separate token bill. Wire a backup OpenRouter key funded in USDC for heavy sprint days.'
        ),
        services: ['llm-api', 'crypto-exchange'],
        terminalTabs: [
          {
            id: 'unix',
            label: copy('macOS / Linux', 'macOS / Linux'),
            code: 'npm install -g @openai/codex\ncodex --login\ncd ~/project && codex',
          },
          {
            id: 'win',
            label: copy('Windows WSL', 'Windows WSL'),
            code: 'wsl --install\nnpm install -g @openai/codex\ncodex --login',
          },
          {
            id: 'toml',
            label: copy('config.toml', 'config.toml'),
            code: '# ~/.codex/config.toml\nmodel = "gpt-5-codex"\napproval_policy = "on-request"\nsandbox_mode = "workspace-write"',
          },
        ],
      },
    ],
  },
  {
    title: copy('ЗВУК И РЕЛИЗЫ', 'SOUND & RELEASES'),
    markerTitle: copy('ЗВУК И РЕЛИЗЫ', 'SOUND & RELEASES'),
    markerRibbon: copy('SUNO PRO  ·  ELEVENLABS  ·  SPOTIFY  ·  ', 'SUNO PRO  ·  ELEVENLABS  ·  SPOTIFY  ·  '),
    result: copy('Соберите демо с вокалом и подготовьте релиз для Spotify и Apple Music.',
      'Build a vocal demo and prepare a release for Spotify and Apple Music.'),
    steps: [
      {
        title: copy('Выберите лицензию до записи', 'Choose a license before recording'),
        body: copy('Для коммерческого релиза в Suno создавайте трек на тарифе Pro или Premier, так как поздняя подписка не переносит права на старое демо.',
          'For a commercial Suno release, create the track on Pro or Premier so commercial rights attach from the start.'),
        services: ['tonivpn', 'virtual-card'],
      },
      {
        title: copy('Соберите аранжировку', 'Build the arrangement'),
        body: copy('Задайте в Suno темп, характер баса и структуру ямы с выходом в дроп.',
          'Specify tempo, bass character and drop transition cues in Suno.'),
        services: ['suno'],
      },
      {
        title: copy('Запишите вокал и войстег', 'Record vocals and a voice tag'),
        body: copy('Сгенерируйте чистую вокальную дорожку в ElevenLabs и проверьте баланс с инструменталом в моно.',
          'Export an isolated vocal stem from ElevenLabs and check mono compatibility against your mix.'),
        services: ['elevenlabs'],
      },
      {
        title: copy('Подготовьте релиз и выплаты', 'Prepare the release and payouts'),
        body: copy('Загрузите WAV-мастер в DistroKid и настройте валютный контур под вывод роялти.',
          'Upload the WAV master to DistroKid and configure your payout rail.'),
        services: ['music-distro', 'crypto-exchange'],
      },
    ],
  },
  {
    title: copy('ЛИЧНЫЙ УЗЕЛ', 'PRIVATE NODE'),
    markerTitle: copy('ЛИЧНЫЙ УЗЕЛ', 'PRIVATE NODE'),
    markerRibbon: copy('EU VPS  ·  ДОМЕН И TLS  ·  ТУННЕЛЬ  ·  ', 'EU VPS  ·  DOMAIN & TLS  ·  TUNNEL  ·  '),
    result: copy('Поднимите собственный европейский VPS с чистым IPv4 и привязанным доменом.',
      'Deploy a private European VPS with dedicated IPv4 and domain routing.'),
    steps: [
      {
        title: copy('Создайте сервер', 'Create a server'),
        body: copy('Арендуйте VPS в Нидерландах или Германии с выделенным IPv4 и входом по SSH-ключу.',
          'Launch a VPS in the Netherlands or Germany with dedicated IPv4 and SSH key login.'),
        services: ['eu-vps'],
      },
      {
        title: copy('Привяжите домен', 'Point your domain at the VPS'),
        body: copy('Пропишите A-запись на IPv4 сервера и выпустите TLS-сертификат.',
          'Create an A record pointing to the server IPv4 and issue a TLS certificate.'),
        services: ['domain-reg'],
      },
      {
        title: copy('Откройте туннель или готовый ключ', 'Open tunnel or managed key'),
        body: copy('Поднимите зашифрованный узел на сервере либо заберите готовый профиль в TONIVPN за 30 секунд.',
          'Start your private node on the VPS or grab a ready connection profile in TONIVPN.'),
        services: ['tonivpn'],
      },
    ],
  },
  {
    title: copy('ВИДЕО И ГОЛОС', 'VIDEO & VOICE'),
    markerTitle: copy('ВИДЕО И ГОЛОС', 'VIDEO & VOICE'),
    markerRibbon: copy('HEYGEN  ·  ДУБЛЯЖ  ·  ЗАПАДНЫЙ ПРОФИЛЬ  ·  ', 'HEYGEN  ·  DUBBING  ·  GLOBAL FEED  ·  '),
    result: copy('Выпуск роликов с цифровым аватаром и дубляжом на зарубежную аудиторию.',
      'Produce avatar videos and localized audio tracks for international channels.'),
    steps: [
      {
        title: copy('Региональный профиль витрины', 'Regional publishing profile'),
        body: copy('Настройте зарубежную eSIM и резидентский прокси под целевую страну зрителей.',
          'Pair a foreign eSIM with a clean residential proxy matched to your target audience.'),
        services: ['travel-esim', 'antidetect-proxy'],
      },
      {
        title: copy('Видеоаватар и липсинк', 'Avatar and lip sync'),
        body: copy('Соберите видеоряд и точную синхронизацию артикуляции в HeyGen.',
          'Generate video takes with accurate lip synchronization in HeyGen.'),
        services: ['heygen'],
      },
      {
        title: copy('Многоязычный дубляж', 'Multilingual dubbing'),
        body: copy('Озвучьте перевод своим клонированным тембром в ElevenLabs.',
          'Dub localized scripts in your cloned voice timbre using ElevenLabs.'),
        services: ['elevenlabs'],
      },
      {
        title: copy('Единый платёжный профиль', 'Unified subscription card'),
        body: copy('Держите подписки видеостека на одной пополняемой карте с запасом лимита.',
          'Manage creative subscriptions on one reloadable virtual card.'),
        services: ['virtual-card'],
      },
    ],
  },
  {
    title: copy('АГЕНТЫ 24/7', '24/7 AGENTS'),
    markerTitle: copy('АГЕНТЫ 24/7', '24/7 AGENTS'),
    markerRibbon: copy('DOCKER N8N  ·  FIRECRAWL  ·  OPENROUTER  ·  ', 'DOCKER N8N  ·  FIRECRAWL  ·  OPENROUTER  ·  '),
    result: copy('Круглосуточные сценарии автоматизации и мониторинга на своём сервере с n8n.',
      'Always-on n8n automation and web monitoring workflows on your own VPS.'),
    steps: [
      {
        title: copy('Запустите n8n в Docker', 'Run n8n in Docker'),
        body: copy('Поднимите контейнер n8n с постоянным томом данных на европейском VPS.',
          'Start an n8n Docker container with persistent storage on a European VPS.'),
        services: ['eu-vps'],
      },
      {
        title: copy('Рабочая линия под бота', 'Dedicated bot account line'),
        body: copy('Закрепите отдельный мобильный номер за служебным аккаунтом уведомлений.',
          'Keep notification and bot accounts isolated on a dedicated mobile number.'),
        services: ['sms-verify'],
      },
      {
        title: copy('Парсинг и языковая модель', 'Web extraction and LLM'),
        body: copy('Свяжите извлечение страниц через Firecrawl со сводкой в OpenRouter.',
          'Pipe clean Markdown from Firecrawl into OpenRouter summaries.'),
        services: ['llm-api', 'web-scraper', 'crypto-exchange'],
      },
    ],
  },
  {
    title: copy('ОПЛАТА В МИРЕ', 'GLOBAL PAY'),
    markerTitle: copy('ОПЛАТА В МИРЕ', 'GLOBAL PAY'),
    markerRibbon: copy('КАРТЫ  ·  ТРЕВЕЛ-ESIM  ·  БРОНИ И ИГРЫ  ·  ', 'CARDS  ·  TRAVEL ESIM  ·  BOOKINGS  ·  '),
    result: copy('Оплата зарубежных броней, сервисов и мобильная связь в поездках без роуминга.',
      'Seamless foreign bookings, subscriptions and travel data without roaming fees.'),
    steps: [
      {
        title: copy('Валютный P2P-контур', 'P2P currency rail'),
        body: copy('Быстрый обмен рублей на стейблкоины внутри защищённого ордера биржи.',
          'Exchange local currency into stablecoins inside an escrowed P2P order.'),
        services: ['crypto-exchange'],
      },
      {
        title: copy('Карта для броней и магазинов', 'Card for bookings and stores'),
        body: copy('Пополняемая карта для отелей, авиабилетов, Steam и цифровых витрин.',
          'Reloadable virtual card for flights, hotels, Steam and digital storefronts.'),
        services: ['virtual-card'],
      },
      {
        title: copy('Интернет сразу после посадки', 'Mobile data upon landing'),
        body: copy('Активируйте пакет тревел-eSIM в телефоне ещё до вылета.',
          'Install your destination travel eSIM profile before boarding.'),
        services: ['travel-esim'],
      },
      {
        title: copy('Защита в сетях отелей', 'Hotel & airport Wi-Fi shield'),
        body: copy('Шифруйте трафик в публичных сетях аэропортов и кафе через TONIVPN.',
          'Encrypt traffic across public airport and hotel Wi-Fi with TONIVPN.'),
        services: ['tonivpn'],
      },
    ],
  },
];

export const SERVICES_CATALOG = Object.fromEntries(
  (Object.keys(services) as ServiceSlug[]).map((slug) => {
    const usedInCabins = guides.flatMap(({ steps }, i) =>
      steps.some((step) => step.services.includes(slug)) ? [i + 1] : []
    );
    return [slug, { slug, ...services[slug], usedInCabins, promoCode: null }];
  })
) as Record<ServiceSlug, Service>;

const hub: Guide & { services: Service[] } = {
  title: copy('АРСЕНАЛ ССЫЛОК', 'MASTER ARSENAL'),
  markerTitle: copy('АРСЕНАЛ ССЫЛОК', 'MASTER ARSENAL'),
  markerRibbon: copy('ВСЕ СЕРВИСЫ СОСТАВА  ·  ЕДИНЫЙ РЕЕСТР  ·  ', 'ALL TRAIN TOOLS  ·  UNIFIED DIRECTORY  ·  '),
  result: copy('Сводный реестр всех инструментов и промокодов из шести вагонов.', 'Unified directory of tools and promo codes from all six cars.'),
  prototypeReady: false,
  steps: [] as CabinStep[],
  services: Object.values(SERVICES_CATALOG).filter((item) => item.usedInCabins.length),
};

export const CABINS_CONFIG = [...guides, hub].map((cabin, index) => ({
  ...cabin,
  index,
  number: String(index + 1).padStart(2, '0'),
  prototypeReady: Boolean(cabin.prototypeReady),
  accent: 'rgb(' + cabinTones[index].map((value) => Math.round(value * 255)).join(' ') + ')',
}));
export const HUB_SERVICES = hub.services;
export const FLAGSHIP_CABIN = CABINS_CONFIG[0];

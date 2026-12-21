import { cabinTones } from './cabinTones.ts';

const copy = (ru: string, en: string) => ({ ru, en });
type Copy = ReturnType<typeof copy>;
export type Category = 'network' | 'payment' | 'hosting' | 'mobile' | 'crypto' | 'ai';

function service(name: string, category: Category, shortRole: Copy, ruPaymentInfo: Copy, benefit: Copy) {
  return { name, category, shortRole, ruPaymentInfo, benefit };
}

const services = {
  tonivpn: service('TONIVPN', 'network',
    copy('VPN для публичного Wi-Fi', 'VPN for public Wi-Fi'),
    copy('Тарифы и оплата в боте', 'Check plans and payment in the bot'),
    copy('Подключение без своего сервера', 'Connect without running a server')),
  'sms-verify': service('Tello', 'mobile',
    copy('Мобильный номер США для SMS', 'US mobile number for texts'),
    copy('Не подтверждена. Уточните страну выпуска карты', 'Unverified. Check card eligibility at checkout'),
    copy('Отдельная линия для рабочего аккаунта', 'A separate line for a work account')),
  'virtual-card': service('Плати по всему миру', 'payment',
    copy('Виртуальная карта для подписок', 'Virtual card for subscriptions'),
    copy('Пополнение в рублях через СБП', 'Top up in RUB via SBP'),
    copy('Курс виден до пополнения', 'See the rate before you top up')),
  'crypto-exchange': service('Bybit', 'crypto',
    copy('Обмен USDT и USDC через P2P', 'P2P exchange for USDT and USDC'),
    copy('P2P, способы зависят от региона и объявления', 'P2P methods vary by region and listing'),
    copy('Сравнение курса и лимитов продавцов', 'Compare seller rates and limits')),
  'llm-api': service('OpenRouter', 'ai',
    copy('API языковых моделей', 'Language model API'),
    copy('USDC или карта в доступных регионах', 'USDC or card in supported regions'),
    copy('Несколько моделей с одним API-ключом', 'Use multiple models with one API key')),
  suno: service('Suno', 'ai',
    copy('Музыка и аранжировка', 'Music and arrangement'),
    copy('Карта через Stripe, проверьте регион', 'Card via Stripe where available'),
    copy('Сравнение вариантов одного трека', 'Compare takes of the same track')),
  elevenlabs: service('ElevenLabs', 'ai',
    copy('Вокал, речь и дубляж', 'Vocals, speech and dubbing'),
    copy('Не подтверждена. Проверьте доступность сервиса', 'Unverified. Check regional availability'),
    copy('Отдельная голосовая дорожка', 'Export a separate voice track')),
  'music-distro': service('DistroKid', 'ai',
    copy('Релизы на Spotify и Apple Music', 'Releases on Spotify and Apple Music'),
    copy('Не подтверждена. Проверьте и вывод роялти', 'Unverified. Check royalty payouts too'),
    copy('Одна загрузка для нескольких площадок', 'One upload for multiple stores')),
  'eu-vps': service('Timeweb Cloud', 'hosting',
    copy('Европейский VPS для Docker и n8n', 'European VPS for Docker and n8n'),
    copy('Рубли через СБП', 'RUB via SBP'),
    copy('Выбор региона при создании сервера', 'Choose the server region at launch')),
  'domain-reg': service('Рег.ру', 'hosting',
    copy('Домен и записи DNS', 'Domain registration and DNS'),
    copy('СБП или банковская карта', 'SBP or bank card'),
    copy('Свой адрес для вебхуков', 'A custom address for webhooks')),
  'travel-esim': service('Airalo', 'mobile',
    copy('Интернет в поездке', 'Mobile data abroad'),
    copy('Не подтверждена. Проверьте регион аккаунта', 'Unverified. Check your account country'),
    copy('Пакет трафика по стране назначения', 'Data plans by destination')),
  'antidetect-proxy': service('IPRoyal', 'network',
    copy('Прокси для проверки локализации', 'Proxy for localization checks'),
    copy('Не подтверждена. Сверьте валюту в корзине', 'Unverified. Check currency at checkout'),
    copy('Проверка своей страницы из другого региона', 'Preview your page from another region')),
  heygen: service('HeyGen', 'ai',
    copy('Видеоаватар и синхронизация губ', 'Video avatar and lip sync'),
    copy('Не подтверждена. Уточните требования к карте', 'Unverified. Check card issuer country'),
    copy('Несколько языковых версий ролика', 'Make multiple language versions')),
  'web-scraper': service('Firecrawl', 'ai',
    copy('Извлечение текста с веб-страниц', 'Extract text from web pages'),
    copy('Не подтверждена. Сверьте условия тарифа', 'Unverified. Check your plan\'s billing terms'),
    copy('Страница в Markdown для n8n', 'Send Markdown to n8n')),
};

export type ServiceSlug = keyof typeof services;
export interface Service {
  slug: ServiceSlug;
  name: string;
  category: Category;
  shortRole: Copy;
  ruPaymentInfo: Copy;
  benefit: Copy;
  promoCode: string | null;
  usedInCabins: number[];
}
export interface CabinStep {
  title: Copy;
  body: Copy;
  services: ServiceSlug[];
  note?: Copy;
  snippets?: { title: Copy; code: string }[];
}
interface Guide {
  title: Copy;
  result: Copy;
  steps: CabinStep[];
}

const guides: Guide[] = [
  {
    title: copy('AI CODEX', 'AI CODEX'),
    result: copy('Установите Codex CLI и войдите через ChatGPT. Разберитесь, когда нужна отдельная подписка Claude.',
      'Install Codex CLI, sign in with ChatGPT and check which subscriptions you need.'),
    steps: [
      {
        title: copy('Проверьте доступ', 'Check availability'),
        body: copy('Сверьте свою страну со списками OpenAI и Anthropic до оплаты. В общей сети подключите VPN. Он не меняет условия регистрации.',
          'Check that OpenAI and Anthropic support your country before you pay. On shared Wi-Fi, use a VPN. The same signup rules still apply.'),
        services: ['tonivpn'],
      },
      {
        title: copy('Оставьте за собой номер', 'Keep control of your number'),
        body: copy('Создайте аккаунт в нужном сервисе. Если он запросит SMS, укажите свой мобильный номер. На одноразовый номер вы можете не получить повторный код.',
          'Create your account. If the service asks for an SMS code, use a mobile line you control. You may need that number again.'),
        services: ['sms-verify'],
      },
      {
        title: copy('Проверьте карту до выпуска', 'Check the card before ordering'),
        body: copy('ChatGPT Plus стоит 20 $ в месяц. Claude оплачивается отдельно и для Codex не нужен. Уточните страну банка по BIN, поддержку 3D Secure и автосписаний. При пополнении через СБП сверьте курс.',
          'ChatGPT Plus costs $20 a month. Claude bills separately and is optional for this setup. Check the issuing country by BIN, 3D Secure and recurring charges. Review the exchange rate before an SBP top-up.'),
        services: ['virtual-card'],
      },
      {
        title: copy('Запустите Codex CLI', 'Run Codex CLI'),
        body: copy('Установите Node.js с npm. В папке проекта выполните команды и войдите через ChatGPT. Попросите Codex объяснить один файл. Настройки ниже можно добавить в ~/.codex/config.toml, если этих ключей ещё нет.',
          'Install Node.js with npm. Run the commands in your project directory, sign in with ChatGPT and ask Codex to explain one file. Add the settings below to ~/.codex/config.toml if those keys are missing.'),
        note: copy('Для отдельного API можно взять OpenRouter. Его баланс не связан с ChatGPT Plus. При покупке через P2P сверьте сеть и валюту счёта. OpenRouter принимает USDC, переводить USDT на этот адрес нельзя.',
          'For a separate API, try OpenRouter. Its balance is independent of ChatGPT Plus. Before buying via P2P, check the invoice network and currency. OpenRouter takes USDC. Do not send USDT to that address.'),
        services: ['llm-api', 'crypto-exchange'],
        snippets: [
          { title: copy('Установка через npm', 'Install with npm'), code: 'npm install -g @openai/codex\ncodex --version\ncodex' },
          { title: copy('Настройки config.toml', 'config.toml settings'), code: 'approval_policy = "on-request"\nsandbox_mode = "workspace-write"' },
        ],
      },
    ],
  },
  {
    title: copy('AI SOUND', 'AI SOUND'),
    result: copy('Соберите демо с вокалом и подготовьте релиз для Spotify и Apple Music.',
      'Build a vocal demo and prepare a release for Spotify and Apple Music.'),
    steps: [
      {
        title: copy('Выберите лицензию до записи', 'Choose a license before recording'),
        body: copy('Проверьте доступность сервиса и оплату из вашей страны. Для коммерческого релиза в Suno создавайте трек на Pro или Premier. Поздняя подписка обычно не даёт прав на старое демо.',
          'Check availability and billing in your country. For a commercial Suno release, create the track on Pro or Premier. Upgrading later generally won\'t cover an earlier demo.'),
        services: ['tonivpn', 'virtual-card'],
      },
      {
        title: copy('Соберите аранжировку', 'Build the arrangement'),
        body: copy('Задайте в Suno темп, характер баса и место для припева. Сделайте два варианта с одним текстом и сравните переход в припев на одинаковой громкости.',
          'Give Suno a tempo, a bass sound and a cue for the chorus. Make two takes with the same lyrics. Match their volumes and listen to the transition into the chorus.'),
        services: ['suno'],
      },
      {
        title: copy('Запишите вокал и войстег', 'Record vocals and a voice tag'),
        body: copy('Начните с одной фразы своим голосом. В ElevenLabs проверьте ударения и длину пауз. Сведите вокал с инструменталом в редакторе и прослушайте мастер в моно.',
          'Start with one phrase in your own voice. Check stress and pauses in ElevenLabs. Mix the vocal with the instrumental in your editor and listen to the master in mono.'),
        services: ['elevenlabs'],
      },
      {
        title: copy('Подготовьте релиз и выплаты', 'Prepare the release and payouts'),
        body: copy('В DistroKid загрузите WAV и обложку, укажите авторов и проверьте правила площадок для ИИ-музыки. Заранее выберите доступный способ вывода роялти. Обмен валюты после выплаты оформляется отдельно.',
          'Upload the WAV and artwork to DistroKid. Credit the writers and check each store\'s AI music rules. Choose an available royalty payout method first. Currency exchange is a separate step after payout.'),
        services: ['music-distro', 'crypto-exchange'],
      },
    ],
  },
  {
    title: copy('PRIVATE NODE', 'PRIVATE NODE'),
    result: copy('Подключитесь к своему VPS по ключу и проверьте, куда указывает домен.',
      'Connect to your VPS with an SSH key and verify where the domain points.'),
    steps: [
      {
        title: copy('Создайте сервер', 'Create a server'),
        body: copy('Выберите доступную локацию в Нидерландах или Германии. Сверьте месячную стоимость с учётом IPv4. Добавьте публичный SSH-ключ и сохраните адрес сервера.',
          'Pick an available region in the Netherlands or Germany. Include IPv4 in the monthly cost. Add your public SSH key and save the server address.'),
        services: ['eu-vps'],
      },
      {
        title: copy('Привяжите домен', 'Point your domain at the VPS'),
        body: copy('Создайте A-запись node для IPv4 сервера. Выполните dig +short node.example.com со своим доменом. В ответе должен быть IPv4 сервера. Для вебхуков настройте HTTPS с действующим TLS-сертификатом.',
          'Create an A record for node pointing to the server IPv4 address. Run dig +short node.example.com with your domain and compare the result with your server\'s IPv4 address. Set up HTTPS with a valid TLS certificate for webhooks.'),
        services: ['domain-reg'],
      },
      {
        title: copy('Откройте SSH-туннель', 'Open an SSH tunnel'),
        body: copy('Подставьте логин и домен. Сверьте отпечаток ключа сервера с панелью провайдера. Пока терминал открыт, в браузере можно указать SOCKS5 на 127.0.0.1, порт 1080. Для готового VPN откройте TONIVPN.',
          'Replace the username and domain. Verify the host fingerprint in the provider console. While the terminal stays open, set your browser to SOCKS5 on 127.0.0.1, port 1080. For a managed VPN, open TONIVPN.'),
        services: ['tonivpn'],
        snippets: [{ title: copy('Туннель с авторизацией по ключу', 'Key-based SSH tunnel'), code: 'ssh -o ExitOnForwardFailure=yes -o PasswordAuthentication=no -N -D 127.0.0.1:1080 user@node.example.com' }],
      },
    ],
  },
  {
    title: copy('AI VIDEO', 'AI VIDEO'),
    result: copy('Соберите короткий ролик с аватаром и подготовьте вторую звуковую дорожку для YouTube, Reels или Shorts.',
      'Make a short avatar video with a second audio track for YouTube, Reels or Shorts.'),
    steps: [
      {
        title: copy('Посмотрите страницу глазами зрителя', 'Check the viewer experience'),
        body: copy('Откройте свою страницу с телефона через мобильную сеть. Для проверки локализации через прокси сравните язык, субтитры и доступность ссылок в целевой стране.',
          'Open your page on a mobile connection. Use a proxy to check how the page looks in your target country. Test the links and check the language and captions.'),
        services: ['travel-esim', 'antidetect-proxy'],
      },
      {
        title: copy('Проверьте синхронизацию губ', 'Test lip sync'),
        body: copy('В HeyGen возьмите своего аватара и фразу со звуками «п» и «б». На этих звуках губы смыкаются. Если движение отстаёт от звука, выровняйте дорожки на коротком фрагменте.',
          'Use your own avatar in HeyGen. Try a line with P and B sounds. The lips should close on both. If the video lags, align the audio and video tracks on a short clip first.'),
        services: ['heygen'],
      },
      {
        title: copy('Уложите перевод в кадр', 'Fit the dub to the shot'),
        body: copy('В ElevenLabs используйте свой голос или голос с разрешением владельца. Сравните последнюю фразу дубляжа с монтажной склейкой. Если реплика длиннее кадра, сократите перевод.',
          'In ElevenLabs, use your own voice or get the speaker\'s permission. Play the last dubbed line across the cut. Shorten the translation if it spills into the next shot.'),
        services: ['elevenlabs'],
      },
      {
        title: copy('Сверьте стоимость экспорта', 'Check export costs'),
        body: copy('Посчитайте минуты видео и дубляжа с учётом повторных дублей. Перед оплатой двух подписок одной картой проверьте лимит и даты продления.',
          'Allow for retakes when counting video and dubbing minutes. If both subscriptions use the same card, check the limit and renewal dates.'),
        services: ['virtual-card'],
      },
    ],
  },
  {
    title: copy('24/7 AGENTS', '24/7 AGENTS'),
    result: copy('Запустите n8n на VPS и соберите сценарий, который по расписанию проверяет страницу и присылает изменения.',
      'Run n8n on a VPS and schedule a workflow that checks a page and sends you the changes.'),
    steps: [
      {
        title: copy('Запустите n8n в Docker', 'Run n8n in Docker'),
        body: copy('На VPS с Docker Compose сохраните файл compose.yaml и выполните docker compose up -d. Откройте туннель с компьютера, заменив адрес сервера. На http://localhost:5678 создайте аккаунт владельца.',
          'Save compose.yaml on a VPS with Docker Compose and run docker compose up -d. Replace the server address and open the tunnel from your computer. Create the owner account at http://localhost:5678.'),
        services: ['eu-vps'],
        snippets: [
          { title: copy('Файл compose.yaml', 'compose.yaml'), code: `services:
  n8n:
    image: docker.n8n.io/n8nio/n8n
    restart: unless-stopped
    ports:
      - "127.0.0.1:5678:5678"
    volumes:
      - n8n_data:/home/node/.n8n
volumes:
  n8n_data:` },
          { title: copy('Доступ с компьютера', 'Connect from your computer'), code: 'ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:5678:127.0.0.1:5678 user@node.example.com' },
        ],
      },
      {
        title: copy('Подключите рабочий аккаунт', 'Connect a work account'),
        body: copy('Если мессенджеру нужен номер, закрепите отдельную линию за владельцем бота. Сохраните токен в Credentials и отправьте себе одно тестовое сообщение.',
          'If the messenger needs a number, keep the bot owner\'s account on a dedicated line. Save the token in Credentials and send yourself one test message.'),
        services: ['sms-verify'],
      },
      {
        title: copy('Отправляйте только изменения', 'Send changes only'),
        body: copy('Соедините Schedule Trigger с HTTP Request к Firecrawl. Возьмите страницу, которую разрешено читать автоматически. Сохраните Markdown в Data Table. При повторном запуске сравните текст через IF. Если он изменился, получите сводку в OpenRouter, отправьте её в чат и обновите запись.',
          'Connect Schedule Trigger to an HTTP Request to Firecrawl. Pick a page that permits automated access. Save the Markdown in a Data Table. On the next run, compare the text with IF. If it changed, get a summary from OpenRouter, send it to the chat and update the row.'),
        note: copy('Храните ключи в Credentials. Если пополняете API криптовалютой, проверьте валюту и сеть в счёте до покупки.',
          'Keep keys in Credentials. For crypto payments, check the currency and network on the invoice before buying.'),
        services: ['llm-api', 'web-scraper', 'crypto-exchange'],
      },
    ],
  },
  {
    title: copy('DIGITAL NOMAD', 'DIGITAL NOMAD'),
    result: copy('Проверьте оплату брони и подготовьте связь до вылета.',
      'Check your booking payment and set up mobile data before departure.'),
    steps: [
      {
        title: copy('Посчитайте итоговый курс', 'Calculate the effective rate'),
        body: copy('Если в вашей стране доступен P2P, сравните, сколько получите после комиссий и вывода. Проверьте валюту и сеть кошелька. Сохраняйте переписку и подтверждения внутри сделки.',
          'If P2P is available in your country, compare what arrives after fees and withdrawal. Match the currency and network to your wallet. Keep the conversation and receipts inside the order.'),
        services: ['crypto-exchange'],
      },
      {
        title: copy('Уточните условия у отеля', 'Ask the hotel about deposits'),
        body: copy('Узнайте, примут ли виртуальную карту на стойке и какую сумму заморозят. Проверьте поддержку Apple Pay у эмитента, а для Steam сверяйте страну магазина и способ оплаты.',
          'Ask whether the desk accepts virtual cards and how much it will hold. Check Apple Pay support with the issuer. For Steam, check the payment method against your store country.'),
        services: ['virtual-card'],
      },
      {
        title: copy('Установите eSIM до вылета', 'Install the eSIM before you fly'),
        body: copy('Проверьте совместимость телефона и момент активации пакета. Сохраните инструкцию офлайн. После посадки выберите eSIM для интернета и проверьте маршрут до отеля.',
          'Check phone compatibility and when the plan starts. Save the instructions offline. After landing, select the eSIM for data and load the route to your hotel.'),
        services: ['travel-esim'],
      },
      {
        title: copy('Проверьте гостиничный Wi-Fi', 'Check hotel Wi-Fi'),
        body: copy('Уточните название сети у персонала и пройдите страницу входа. Затем подключите VPN и проверьте соединение. Если браузер предупреждает о сертификате, закройте страницу.',
          'Confirm the network name with staff and complete the sign-in page. Connect the VPN and test the connection. Close the page if your browser warns you about a certificate.'),
        services: ['tonivpn'],
      },
    ],
  },
];

export const SERVICES_CATALOG = Object.fromEntries(
  (Object.keys(services) as ServiceSlug[]).map(slug => {
    const usedInCabins = guides.flatMap(({ steps }, i) =>
      steps.some(step => step.services.includes(slug)) ? [i + 1] : []
    );
    return [slug, { slug, ...services[slug], usedInCabins, promoCode: null }];
  })
) as Record<ServiceSlug, Service>;

const hub = {
  title: copy('АРСЕНАЛ', 'MASTER HUB'),
  result: copy('Сервисы и промокоды из шести вагонов.', 'Tools and promo codes from all six guides.'),
  steps: [],
  services: Object.values(SERVICES_CATALOG).filter(service => service.usedInCabins.length),
};

export const CABINS_CONFIG = [...guides, hub].map((cabin, index) => ({
  ...cabin,
  index,
  number: String(index + 1).padStart(2, '0'),
  accent: 'rgb(' + cabinTones[index].map(value => Math.round(value * 255)).join(' ') + ')',
}));
export const HUB_SERVICES = hub.services;

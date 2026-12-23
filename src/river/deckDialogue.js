import { safeStorage } from '../utils/storage.ts';
import { meetings, answerDelay, lineLength } from './encounters.js';

// Keep each reply with its question in both languages. These conversations
// follow the same two couples across successive passes of the liner.
const pool = [
  ['Я Лёша. Потанцуем?', 'Ася. Давай!', 'Alex. Wanna dance?', "I'm Asya. Sure!"],
  ['Как тебе сет?', 'Я уже без каблуков', 'How’s the set?', 'My heels are off!'],
  ['Помнишь наш шаг?', 'С левой, да?', 'Remember our step?', 'Left foot first?'],
  ['Ты откуда?', 'Из Казани. А ты?', 'Where are you from?', 'Kazan. You?'],
  ['Угадай, что дальше', 'Тот трек с трубой?', 'Guess what’s next', 'The trumpet track?'],
  ['Пойдём к воде?', 'После припева!', 'Closer to the water?', 'After the chorus!'],
  ['Ты диджея знаешь?', 'Мы соседи', 'You know the DJ?', 'We’re neighbours'],
  ['Покажешь поворот?', 'Дай руку', 'Show me that turn?', 'Give me your hand'],
  ['Кофе на рассвете?', 'С корицей, ладно?', 'Coffee at sunrise?', 'With cinnamon?'],
  ['Это ты свистишь?', 'Узнал всё-таки!', 'Is that you whistling?', 'You caught me!'],
  ['Сколько уже танцуем?', 'А сколько плывём?', 'How long’s it been?', 'When did we sail?'],
  ['Хочешь за пульт?', 'Я лучше попою', 'Want to try the decks?', 'I’d rather sing'],
  ['Ася, ты загадывала?', 'На каждом мосту!', 'Did you make a wish?', 'At every bridge!'],
  ['Слышишь, как поют?', 'Это мои друзья!', 'Hear them singing?', 'Those are my friends!'],
  ['Где твои туфли?', 'Под диваном', 'Where are your shoes?', 'Under the sofa'],
  ['Знаешь эти слова?', 'Только припев', 'Know the words?', 'Just the chorus'],
  ['Кто тебя так учил?', 'Старшая сестра', 'Who taught you that?', 'My big sister'],
  ['Тебя не укачало?', 'Я выросла на яхте', 'Feeling seasick?', 'Grew up on a boat'],
  ['Снимем на плёнку?', 'Остался один кадр', 'Shoot it on film?', 'One frame left'],
  ['Ещё кружок?', 'А капитан не против?', 'Another lap?', 'Is the captain in?'],
];

const floor = [
  ['Привет, я Лера', 'Марк. Станцуем?', "Hi, I’m Lera", 'Mark. Shall we dance?'],
  ['Ты тоже один?', 'Уже вдвоём', 'Here on your own?', 'There’s two of us now'],
  ['Классный ритм!', 'Веди, я за тобой', 'Love this groove!', 'I’ll follow your lead'],
  ['Что за трек?', 'Сейчас зашазамлю', 'What’s this track?', 'I’ll Shazam it'],
  ['Давно танцуешь?', 'Со школы. А ты?', 'Been dancing long?', 'Since school. You?'],
  ['А где мы виделись?', 'У сцены, в пятницу', 'Where did we meet?', 'By the stage, Friday'],
  ['Ну как мой шаг?', 'Научи меня так же', 'How’s my footwork?', 'Teach me that move'],
  ['Это твой винил?', 'Да, нашёл в Тбилиси', 'Your record?', 'Found it in Tbilisi'],
  ['Смотри, нас снимают', 'Улыбнись!', 'We’re on camera', 'Give them a smile!'],
  ['Ты с кем приехал?', 'С барабанщиком', 'Who’d you come with?', 'The drummer'],
  ['Хочешь на нос?', 'Там же скейтеры!', 'Up to the bow?', 'With the skaters?'],
  ['Я сбилась!', 'Подхвачу на раз', 'Lost the beat!', 'I’ve got you on one'],
  ['Ты читаешь по губам?', 'Тут пришлось', 'Can you lip-read?', 'Had to learn here'],
  ['А если медленнее?', 'Давай в полтемпа', 'A little slower?', 'Let’s go half-time'],
  ['Откуда этот шрам?', 'Первая доска', 'How’d you get that scar?', 'My first skateboard'],
  ['У тебя есть группа?', 'Ищем вокалистку', 'You’re in a band?', 'We need a singer'],
  ['Чего улыбаешься?', 'Ты поёшь басами!', 'What’s so funny?', 'You’re singing the bass!'],
  ['Дашь наушник?', 'Тебе левый?', 'Can I have one earbud?', 'Left one?'],
  ['Там светает?', 'Это прожектор', 'Is that the sunrise?', 'It’s a spotlight'],
  ['До последнего трека?', 'И на бис!', 'Till the last track?', 'And the encore!'],
];

const bar = [
  ['Я работаю в порту', 'I work at the port'],
  ['Мне безо льда, плиз', 'No ice, please'],
  ['Я с ночной смены', 'Just off the night shift'],
  ['Я впервые на борту', 'My first time on board'],
  ['Вон там мой дом', 'That’s my place there'],
  ['Я когда-то тут играл', 'I played here once'],
  ['Пойду искать своих', 'Off to find my crew'],
  ['Мой брат за пультом', 'My brother’s on deck'],
  ['Я за мятным чаем', 'Mint tea for me'],
  ['Пора учиться танцам', 'Time for dance lessons'],
  ['Соскучился по реке', 'I missed this river'],
  ['Еле успел к отплытию', 'Barely made the boat'],
  ['С утра на репетицию', 'Rehearsal at dawn'],
  ['А я родом с Волги', 'I grew up on the Volga'],
  ['Люблю этот поворот', 'Love this bend'],
  ['У меня тут свидание', 'I’ve got a date here'],
  ['Я бы жил на воде', 'I’d live on the water'],
  ['Завтра сплю до трёх', 'Sleeping till three'],
  ['Это мой выпускной', 'It’s my graduation'],
  ['Я здесь за компанию', 'Along for the ride'],
];

const dj = [
  ['Это мой ремикс', 'This is my remix'],
  ['А теперь бас', 'Here comes the bass'],
  ['Кто просил диско?', 'Who asked for disco?'],
  ['Этот трек для вас', 'This one’s for you'],
  ['Слышите саксофон?', 'Hear that sax?'],
  ['Поставлю белый лейбл', 'Time for a white label'],
  ['Узнали вступление?', 'Know that intro?'],
  ['Проверим сабы', 'Let’s test the subs'],
  ['Мой первый релиз', 'My first release'],
  ['Вот тут хлопаем!', 'Clap right here!'],
  ['Сведу на слух', 'Mixing by ear'],
  ['Эту ставлю на бис', 'One for the encore'],
  ['Готовы петь?', 'Ready to sing?'],
  ['Нашёл на кассете', 'Found this on tape'],
  ['Люблю этот брейк', 'Love this break'],
  ['Сейчас будет хаус', 'House coming up'],
  ['Записал дома вчера', 'Made this last night'],
  ['Слышно на носу?', 'Can you hear me up front?'],
  ['Мой сет пишется?', 'Are we recording?'],
  ['Ловите переход', 'Catch this blend'],
];

const scripts = [pool, floor, bar, dj];
const lineTags = [
  pool.map(() => 'neutral'),
  floor.map((row) =>
    row[0] === 'Чего улыбаешься?'
      ? 'drop'
      : row[0] === 'А если медленнее?'
        ? 'breakdown'
        : 'neutral'
  ),
  bar.map(() => 'neutral'),
  dj.map((row) =>
    row[0] === 'А теперь бас' ||
    row[0] === 'Проверим сабы' ||
    row[0] === 'Вот тут хлопаем!' ||
    row[0] === 'Слышно на носу?' ||
    row[0] === 'Сейчас будет хаус'
      ? 'drop'
      : row[0] === 'Люблю этот брейк' ||
          row[0] === 'Ловите переход' ||
          row[0] === 'Сведу на слух' ||
          row[0] === 'Узнали вступление?' ||
          row[0] === 'Слышите саксофон?' ||
          row[0] === 'Готовы петь?'
        ? 'breakdown'
        : 'neutral'
  ),
];
const cues = [];
for (const slot of [0, 1]) {
  const [a, b, start] = meetings[slot];
  cues.push({ start, id: a, duration: lineLength, slot, reply: false },
    { start: start + answerDelay, id: b, duration: lineLength, slot, reply: true });
}
cues.push({ start: 39.34, id: 43, duration: 2.64, slot: 2 },
  { start: 49.77, id: 57, duration: 2.85, slot: 3 });

export function resolveDialogueBucket(context) {
  if (!context || !context.playing) return 'paused';
  if (
    context.phase === 'drop' ||
    ((context.lowRatio ?? 0) >= 0.94 && (context.bass ?? 0) >= 0.52)
  ) {
    return 'drop';
  }
  if (context.phase === 'breakdown' || context.phase === 'build') {
    return 'breakdown';
  }
  return 'neutral';
}

export function thoughtAt(t) {
  if (t < cues[0].start || t > 53) return;
  for (const cue of cues)
    if (t >= cue.start && t < cue.start + cue.duration) return cue;
}

// Save only the next index for each scene. A seek or locale switch reuses
// the conversation selected for this lap, including a late entry on a reply.
export function dialogue(storage = safeStorage) {
  const current = [];
  const caches = scripts.map(() => new Map());
  const lapOrder = [];
  const lastIndex = [];
  const cursors = [];
  function readCursor(slot) {
    if (cursors[slot] === undefined) {
      const key = 'radiotv_deck_line_' + slot;
      const saved = Number(storage.getItem(key));
      const len = scripts[slot].length;
      cursors[slot] = Number.isInteger(saved) && saved >= 0 && saved < len ? saved : 0;
    }
    return cursors[slot];
  }
  function rememberLap(lap) {
    const existing = lapOrder.indexOf(lap);
    if (existing !== -1) lapOrder.splice(existing, 1);
    lapOrder.push(lap);
    while (lapOrder.length > 32) {
      const evicted = lapOrder.shift();
      for (const cache of caches) cache.delete(evicted);
    }
  }
  function pickIndex(slot, bucket, start, exclude) {
    const tags = lineTags[slot];
    const len = tags.length;
    if (bucket === 'drop' || bucket === 'breakdown') {
      for (let step = 0; step < len; step++) {
        const idx = (start + step) % len;
        if (tags[idx] === bucket && idx !== exclude) return idx;
      }
    }
    for (let step = 0; step < len; step++) {
      const idx = (start + step) % len;
      if (tags[idx] === 'neutral' && idx !== exclude) return idx;
    }
    return start % len;
  }
  return (cue, lap, english, context) => {
    const { slot, reply } = cue;
    const script = scripts[slot];
    if (context === undefined) {
      if (current[slot]?.lap !== lap) {
        const key = 'radiotv_deck_line_' + slot;
        const saved = Number(storage.getItem(key));
        const index = Number.isInteger(saved) && saved >= 0 && saved < script.length ? saved : 0;
        current[slot] = { lap, entry: script[index] };
        storage.setItem(key, String((index + 1) % script.length));
      }
      const row = current[slot].entry;
      return row[(english ? row.length / 2 : 0) + (reply ? 1 : 0)];
    }
    const bucket = resolveDialogueBucket(context);
    const cache = caches[slot];
    let record = cache.get(lap);
    if (record) {
      if (!context.playing && record.tag === 'drop') {
        const index = pickIndex(slot, 'paused', record.index, record.index);
        record = {
          entry: script[index],
          index,
          tag: lineTags[slot][index],
          bucket: 'paused',
        };
        cache.set(lap, record);
        lastIndex[slot] = index;
      }
    } else {
      const start = readCursor(slot);
      const index = pickIndex(slot, bucket, start, lastIndex[slot]);
      record = {
        entry: script[index],
        index,
        tag: lineTags[slot][index],
        bucket,
      };
      cache.set(lap, record);
      rememberLap(lap);
      lastIndex[slot] = index;
      const nextCursor = (index + 1) % script.length;
      cursors[slot] = nextCursor;
      storage.setItem('radiotv_deck_line_' + slot, String(nextCursor));
    }
    const row = record.entry;
    return row[(english ? row.length / 2 : 0) + (reply ? 1 : 0)];
  };
}

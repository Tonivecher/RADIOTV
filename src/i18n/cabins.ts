import type { Category } from '../constants/cabins';
import type { RadioLocale } from './translations';

const categories = {
  ru: { all: 'Все', network: 'Сеть и VPN', payment: 'Карты и оплата', hosting: 'VPS и домены', mobile: 'Номера и eSIM', crypto: 'Крипта и кассы', ai: 'Нейросети' },
  en: { all: 'All', network: 'Network & VPN', payment: 'Cards & payments', hosting: 'VPS & domains', mobile: 'Numbers & eSIM', crypto: 'Crypto & payouts', ai: 'AI tools' },
} satisfies Record<RadioLocale, Record<Category | 'all', string>>;

export const cabinLabels = {
  ru: {
    guides: 'Гайды по вагонам', car: 'Вагон', cars: 'Вагоны', open: 'Открыть', close: 'Вернуться к свободному облёту',
    steps: 'шага', copy: 'Копировать', copied: 'Скопировано', failed: 'Выделите и скопируйте вручную',
    promo: 'Промокод', go: 'Перейти', payment: 'Оплата из РФ', filter: 'Категория', categories: categories.ru,
    search: 'Найти сервис или задачу', count: 'Сервисы', empty: 'По этому запросу ничего нет.', clear: 'Сбросить фильтры',
    disclosure: 'По партнёрским ссылкам радио может получить комиссию.',
  },
  en: {
    guides: 'Train guides', car: 'Car', cars: 'Cars', open: 'Open', close: 'Return to the free camera',
    steps: 'steps', copy: 'Copy', copied: 'Copied', failed: 'Select and copy manually',
    promo: 'Promo code', go: 'Visit', payment: 'Payment from Russia', filter: 'Category', categories: categories.en,
    search: 'Search by service or task', count: 'Services', empty: 'No matches for this search.', clear: 'Clear filters',
    disclosure: 'The station may earn a commission on affiliate links.',
  },
};

import type { Category } from '../constants/cabins';
import type { RadioLocale } from './translations';

const categories = {
  ru: {
    all: 'Все',
    network: 'Сеть и VPN',
    payment: 'Карты и оплата',
    hosting: 'VPS и домены',
    mobile: 'Номера и eSIM',
    crypto: 'Крипта и кассы',
    ai: 'Нейросети',
  },
  en: {
    all: 'All',
    network: 'Network & VPN',
    payment: 'Cards & payments',
    hosting: 'VPS & domains',
    mobile: 'Numbers & eSIM',
    crypto: 'Crypto & payouts',
    ai: 'AI tools',
  },
} satisfies Record<RadioLocale, Record<Category | 'all', string>>;

export const cabinLabels = {
  ru: {
    guides: 'Семь вагонов состава',
    car: 'Вагон',
    cars: 'Вагоны',
    backToTrain: 'Все вагоны',
    backToRoam: 'В эфир',
    expand: 'Разбор',
    collapse: 'Свернуть',
    emptyGlass: 'Секции этого вагона готовятся к проекции.',
    inactiveHint: 'Ссылка отключена на этапе ревью',
    copy: 'Копировать',
    copied: 'Скопировано',
    failed: 'Вручную',
    categories: categories.ru,
  },
  en: {
    guides: 'Seven train coaches',
    car: 'Car',
    cars: 'Cars',
    backToTrain: 'All cars',
    backToRoam: 'Live view',
    expand: 'Readout',
    collapse: 'Collapse',
    emptyGlass: 'Sections for this coach are staged for projection.',
    inactiveHint: 'Link inactive during review',
    copy: 'Copy',
    copied: 'Copied',
    failed: 'Manual',
    categories: categories.en,
  },
};

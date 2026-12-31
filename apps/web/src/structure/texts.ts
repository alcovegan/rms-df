import type { TextProblem } from '@rms/domain';

import type { StructureKind } from '../addresses.ts';
import { commonRefusals, type FateTexts, type RefusalTexts, sendingTexts } from '../forms/texts.ts';
import type { StructureField } from './kinds.ts';

export const structureTexts = {
  heading: 'Структура группы',
  explanation: 'Города, заведения, их бренды и склады.',
  loading: 'Загружаем структуру…',
  olderData: 'Ниже — то, что загружено раньше.',
  noVenues: 'Заведений здесь пока нет.',
  brandsOf: 'Бренды:',
  warehouses: 'Склады',
  sharedWarehouses: 'Общие склады',
  brands: 'Бренды',
  legalEntities: 'Юридические лица',
  /** Before the name of its legal entity. */
  owner: 'Чей:',
  correct: 'Исправить',
} as const;

export const noVenuesText = {
  heading: 'Заведений пока нет',
  /** The things that are missing follow. */
  first: 'Сначала добавьте',
  ready: 'Нажмите «Добавить заведение»: его склад появится вместе с ним.',
} as const;

/** What has to be there before the first venue. */
export const neededFirst = { city: 'город', brand: 'бренд', 'legal-entity': 'юридическое лицо' } as const satisfies Partial<Record<StructureKind, string>>;

export const addNames: Readonly<Record<StructureKind, string>> = {
  city: 'Добавить город',
  brand: 'Добавить бренд',
  'legal-entity': 'Добавить юридическое лицо',
  venue: 'Добавить заведение',
  warehouse: 'Добавить склад',
};

export const kindNames: Readonly<Record<StructureKind, string>> = {
  city: 'Город',
  brand: 'Бренд',
  'legal-entity': 'Юридическое лицо',
  venue: 'Заведение',
  warehouse: 'Склад',
};

export const newHeadings: Readonly<Record<StructureKind, string>> = {
  city: 'Новый город',
  brand: 'Новый бренд',
  'legal-entity': 'Новое юридическое лицо',
  venue: 'Новое заведение',
  warehouse: 'Новый склад',
};

export const newExplanations: Readonly<Partial<Record<StructureKind, string>>> = {
  brand: 'Бренд — название, под которым гости знают заведение и его меню.',
  'legal-entity': 'Юридическое лицо — организация или предприниматель, от чьего имени покупают и продают товар.',
  venue: 'Склад появится вместе с заведением, и туда сразу можно принимать товар.',
};

export const correctionHeadings: Readonly<Record<StructureKind, string>> = {
  city: 'Исправить город',
  brand: 'Исправить бренд',
  'legal-entity': 'Исправить юридическое лицо',
  venue: 'Исправить заведение',
  warehouse: 'Исправить склад',
};

export const structureFormTexts = {
  ...sendingTexts,
  loading: 'Загружаем структуру…',
  toStructure: 'К структуре группы',
  user: 'Кто записывает',
  add: 'Добавить',
  correct: 'Исправить',
  asAnother: 'Добавить как новое',
  everywhere: 'Новое название появится везде, и в прошлых днях тоже.',
  venueStays: 'Бренды и склады здесь не меняются.',
  unchanged: 'Вы ничего не изменили',
  noUmbrella: 'Нет, бренд сам по себе',
  umbrellaHint: 'Зонтичный бренд объединяет несколько других, например для пиццы, суши и кофе.',
  wholeGroup: 'Общий склад группы',
  noBrands: 'Брендов пока нет.',
  taken: 'Такое название уже есть',
  now: 'Сейчас записано:',
} as const;

export const fieldNames: Readonly<Record<StructureField, string>> = {
  name: 'Название',
  cityId: 'Город',
  address: 'Адрес',
  brandIds: 'Бренды',
  warehouseName: 'Название склада',
  venueId: 'Где склад',
  legalEntityId: 'Юридическое лицо — хозяин склада',
  umbrellaBrandId: 'Входит в зонтичный бренд',
};

export const choosePlaceholders = { cityId: 'Выберите город', venueId: 'Выберите место', legalEntityId: 'Выберите хозяина' } as const satisfies Partial<Record<StructureField, string>>;

const textMistakes = { too_long: 'Слишком длинно: можно не больше 100 знаков', unreadable: 'Здесь есть невидимые знаки. Сотрите и наберите заново' } as const;
export const fieldMistakes: Readonly<Record<StructureField, Partial<Record<TextProblem, string>>>> = {
  name: { ...textMistakes, missing: 'Введите название' },
  address: { ...textMistakes, missing: 'Введите адрес', too_long: 'Слишком длинно: можно не больше 200 знаков' },
  warehouseName: { ...textMistakes, missing: 'Введите название склада' },
  cityId: { missing: 'Выберите город' },
  venueId: { missing: 'Выберите, где склад' },
  legalEntityId: { missing: 'Выберите юридическое лицо' },
  brandIds: { missing: 'Отметьте хотя бы один бренд', too_long: 'Можно отметить не больше десяти брендов' },
  umbrellaBrandId: {},
};

export function describeTaken(name: string | undefined): string {
  return name === undefined ? structureFormTexts.taken : `${structureFormTexts.taken}: «${name}»`;
}

/** Empty while the venue has no name. */
export function suggestWarehouseName(venueName: string): string {
  const name = venueName.trim();
  return name === '' ? '' : `Склад ${name}`;
}

export const structureFate: FateTexts = {
  notSent: 'Не отправлено. Всё введённое на месте, попробуйте ещё раз.',
  unknown: 'Неизвестно, записано ли это. Нажмите «Повторить отправку»: дважды оно не запишется.',
  unknownWithoutForm: 'Неизвестно, записано ли то, что вы отправили. Как только связь вернётся, здесь появится кнопка «Повторить отправку».',
};

export const structureRefusals: RefusalTexts = {
  ...commonRefusals,
  recorded_differently: {
    heading: 'Под этим номером уже записано другое',
    explanation: 'Так бывает, если страницу открыли в двух вкладках. Посмотрите структуру группы. Если нужного там нет, добавьте его как новое: введённое останется.',
  },
  invalid_request: {
    heading: 'RMS не приняла введённое',
    explanation: 'Ничего не записано. Проверьте поля и отправьте ещё раз. Если не поможет, сообщите тому, кто настраивает систему.',
  },
  not_found: {
    heading: 'Чего-то из выбранного больше нет',
    explanation: 'Ничего не записано. Проверьте, что выбрано, и отправьте ещё раз.',
  },
  umbrella_has_umbrella: {
    heading: 'Этот бренд нельзя сделать зонтичным',
    explanation: 'Ничего не записано. Зонтичный бренд сам не входит в другой. Выберите другой зонтичный бренд или ни одного.',
  },
  changed_meanwhile: {
    heading: 'Пока вы печатали, это исправил кто-то другой',
    explanation: 'Ваше исправление не записано, но осталось в полях. Если нужно именно оно, нажмите «Исправить» ещё раз.',
  },
};

export const unknownPartTexts = {
  heading: 'Такого в структуре нет',
  explanation: 'Проверьте адрес или выберите нужное в структуре группы.',
} as const;

export const recordedTexts = {
  corrected: 'Исправлено',
  noTill: 'Касса не подключена: продажи появятся, когда её подключат.',
  /** Its name follows. */
  warehouse: 'Вместе с ним появился склад',
  opening: 'Введите начальный остаток',
} as const;

const added: Readonly<Record<StructureKind, string>> = {
  city: 'Город добавлен',
  brand: 'Бренд добавлен',
  'legal-entity': 'Юридическое лицо добавлено',
  venue: 'Заведение добавлено',
  warehouse: 'Склад добавлен',
};

/** «Заведение добавлено: Кофейня на Мира», after the recording and in the journal. */
export function describeAdded(kind: StructureKind, name: string): string {
  return `${added[kind]}: ${name}`;
}

/** In the journal. */
export const entryTexts = {
  brands: 'Бренды',
  warehouse: 'Склад',
  umbrella: 'Входит в зонтичный бренд',
  wholeGroup: structureFormTexts.wholeGroup,
  /** Instead of an umbrella brand. */
  wasNone: 'не было',
  isNone: 'теперь нет',
  changes: {
    name: { changed: 'Название исправлено', was: 'было', became: 'стало' },
    address: { changed: 'Адрес исправлен', was: 'был', became: 'стал' },
    city: { changed: 'Город исправлен', was: 'был', became: 'стал' },
    umbrellaBrand: { changed: 'Зонтичный бренд исправлен', was: 'был', became: 'стал' },
  },
} as const;

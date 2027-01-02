/** Words for an owner who knows neither trade terms nor RMS: short, with the names of things and with the next step. */
export const morningTexts = {
  heading: 'Утро',
  yesterday: 'Вчера',
  loading: 'Загружаем вчерашний день…',
  olderData: 'Ниже — то, что загружено раньше.',
} as const;

/** Of a city or of a set of brands alone. It is only ever called by its name. */
export const partTexts = {
  /** «Лесногорье: вчера, 31 декабря» */
  yesterday: 'вчера',
  wholeGroup: 'Вся группа',
  /** For somebody whose role works only in some of the venues: those are everything that they see. */
  ownVenues: 'Ваши заведения',
  withoutBrand: 'Без бренда',
} as const;

/** There is no such part, or not any more. */
export const unknownPartTexts = {
  city: {
    heading: 'Такого города нет',
    explanation: 'Проверьте адрес страницы или откройте всю группу и выберите город там.',
    inOwnVenues: 'Проверьте адрес страницы или откройте свои заведения и выберите город там.',
  },
  brand: {
    heading: 'Такого бренда нет',
    explanation: 'Возможно, в заведениях теперь работают другие бренды. Откройте всю группу и выберите бренд там.',
    inOwnVenues: 'Возможно, в заведениях теперь работают другие бренды. Откройте свои заведения и выберите бренд там.',
  },
} as const;

/** For everybody else than an owner: nobody else can choose one. */
export const targetTexts = { byOwner: 'План задаёт владелец' } as const;

export const brightTexts = {
  overspent: 'Вчера переплатили за продукты',
  saved: 'Вчера уложились в план',
  lessThanPlanned: 'меньше плана на',
  asPlanned: 'ровно по плану',
  most: 'Больше всех —',
  /** Only one venue has worked. */
  where: 'Заведение:',
  stillOverspent: 'Но переплата тоже есть. Больше всех —',
  dearerOne: 'Подорожало:',
  dearerMany: 'Подорожали:',
  toCost: 'к себестоимости',
  onlyKnown: 'Посчитали только блюда с известной себестоимостью.',
  leftOut: 'Сюда не вошли:',
  whyLeftOut: 'Почему — в списке заведений.',
  look: 'Посмотреть',

  calculating: 'Считаем, во что обошлись продукты',
  calculatingOne: 'Обычно это занимает несколько секунд. Страница обновится сама.',
  waitsFor: 'Ждём:',
  waitsForMany: 'Готовые заведения уже видны ниже.',

  noShift: 'Вчера смен не было',
  noShiftAdvice: 'Если вчера работали, откройте «Смены» и проверьте, что касса передала продажи.',
  shiftOfToday: 'Сегодня смена уже началась:',
  tomorrow: 'Завтра утром её цифры будут здесь.',
  openShifts: 'Открыть смены',

  noTill: 'Касса не подключена',
  noTillAdvice: 'Выручку и проданные блюда RMS берёт из кассы. Попросите того, кто настраивает систему, подключить её.',

  unassigned: 'Вчерашние продажи не привязаны к заведению',
  /** The sum follows. */
  unassignedSum: 'Касса продала на',
  unassignedAdvice: 'RMS не знает, в каком заведении она работает. Сообщите тому, кто настраивает систему: после этого цифры появятся здесь.',

  maybeUnassigned: 'Вчерашних продаж не видно',
  maybeUnassignedAdvice: 'Часть вчерашних продаж не привязана к заведению. Они показаны на общем экране.',
  openWhole: 'Открыть общий экран',

  noTarget: 'Плана фудкоста пока нет',
  setTarget: 'Задайте план фудкоста',
  setTargets: 'Задайте план фудкоста каждому заведению:',
  setTargetsBelow: 'Задайте план фудкоста каждому заведению в списке ниже.',
  noTargetAdvice: 'План — какую часть выручки можно потратить на продукты. С ним будет видно, переплатили вчера или уложились.',

  unknownCost: 'Во что обошлись продукты, пока неизвестно',
} as const;

export const foodCostTexts = {
  heading: 'Фудкост',
  target: 'План',
  noTarget: 'План не задан',
  noCommonTarget: 'Общего плана нет: он задан не всем заведениям',
  incomplete: 'неполный',
  withoutCost: 'Выручка без себестоимости —',
  calculating: 'Считаем…',
  unknown: 'Неизвестен',
  unknownWhy: 'Себестоимости нет ни у одного блюда',
  noRevenue: 'Выручки не было, сравнить не с чем',
  unassigned: 'Пока неизвестен',
  noShift: 'Вчера смен не было',
} as const;

export const revenueTexts = {
  heading: 'Выручка',
  unassigned: 'Пока неизвестна',
  noShift: 'Вчера смен не было',
  averageReceipt: 'средний чек',
  /** By `Date.getUTCDay()`. */
  weekBefore: ['Прошлое воскресенье', 'Прошлый понедельник', 'Прошлый вторник', 'Прошлая среда', 'Прошлый четверг', 'Прошлая пятница', 'Прошлая суббота'],
  noShiftWeekBefore: [
    'В прошлое воскресенье смен не было',
    'В прошлый понедельник смен не было',
    'В прошлый вторник смен не было',
    'В прошлую среду смен не было',
    'В прошлый четверг смен не было',
    'В прошлую пятницу смен не было',
    'В прошлую субботу смен не было',
  ],
  oneOpen: 'Одна смена ещё открыта, цифры могут вырасти.',
  manyOpen: 'Ещё открыты смены:',
  mayGrow: 'Цифры могут вырасти.',
} as const;

export const venuesTexts = {
  heading: 'Заведения',
  structure: 'Структура группы',
  /** Two buttons. */
  divided: 'Как разбить список',
  byCity: 'По городам',
  byBrand: 'По брендам',
  venue: 'Заведение',
  revenue: 'Выручка',
  lastDays: 'Фудкост, 28 дней',
  foodCost: 'Фудкост',
  overspend: 'Переплата',
  noTill: 'Касса не подключена',
  noShift: 'Вчера смен не было',
  /** The till has sold something that belongs to no venue, and it may be this one. */
  noSales: 'Вчерашних продаж не видно',
  open: 'смена ещё открыта',
  calculating: 'Считаем себестоимость…',
  unknownCost: 'Себестоимость неизвестна',
  incomplete: 'неполный',
  noTarget: 'План не задан',
  setTarget: 'Задать план фудкоста',
  unassigned: 'не относятся ни к одному заведению и в суммы выше не вошли: RMS не знает, где работает касса. Сообщите тому, кто настраивает систему.',
  /** After the sum. */
  unassignedYesterday: 'за вчера',
} as const;

export const tillTexts = {
  lastAnswer: 'Последний раз касса отвечала',
  incomplete: 'поэтому вчерашняя выручка может быть неполной.',
  neverAnswered: 'Касса ещё ни разу не ответила, поэтому вчерашняя выручка может быть неполной.',
} as const;

/** Why a cost is not known, with the names of the dishes after a colon, and what to do. */
export const unknownCostTexts = {
  noRecipe: 'Нет рецептуры:',
  noRecipeAdvice: 'Запишите рецептуру с датой этого дня или раньше. Себестоимость появится, если продукты уже были на складе.',
  writeRecipe: 'Записать рецептуру',
  unmatchedOne: 'RMS не знает блюдо:',
  unmatchedMany: 'RMS не знает блюда:',
  unmatchedAdvice: 'Сообщите тому, кто настраивает систему.',
  /** The name of the warehouse stands between them, and the products follow. */
  onStock: 'На складе',
  wasNot: 'не было:',
  missingAdvice: 'Введите их начальный остаток: у следующих продаж себестоимость будет.',
  /** An earlier server names only the dishes. */
  noPrice: 'На складе не было продуктов для блюд:',
  noPriceAdvice: 'Введите начальный остаток этих продуктов: у следующих продаж себестоимость будет.',
  enterOpening: 'Ввести начальный остаток',
  noWarehouse: 'RMS не знает, с какого склада продаёт касса.',
  nameless: 'без названия',
} as const;

export const chartTexts = {
  overspend: 'Переплата за продукты по дням',
  foodCost: 'Фудкост по дням',
  revenue: 'Выручка по дням',
  days: '28 дней',
  from: 'с',
  to: 'по',
  yesterday: 'вчера',
  target: 'план',
  noShift: 'Смен не было',
  calculating: 'Себестоимость ещё считается',
  unknownCost: 'Себестоимость неизвестна',
  noTarget: 'План не задан',
  noFoodCost: 'Выручки не было',
  overspent: 'Переплата',
  saved: 'Меньше плана на',
  asPlanned: 'Ровно по плану',
  incomplete: 'День неполный: без себестоимости',
  ofRevenue: 'выручки',
  highest: 'Максимум',
  lowest: 'Минимум',
  /** Below the chart, only if it has such a day. The word itself is said when somebody reads the day. */
  hollowColumns: 'Пустые столбики — дни, когда себестоимость известна не у всех блюд.',
  hollowDots: 'Пустые кружки — дни, когда себестоимость известна не у всех блюд.',
} as const;

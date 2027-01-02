import type { BroughtDocument } from './ask-venue-day.ts';

export const dayTexts = {
  loading: 'Загружаем день…',
  venue: 'Заведение',
  toMorning: 'К утреннему экрану',
  changeTarget: 'Изменить план',
  chooseTarget: 'Задать план',
  setTarget: 'Задайте план фудкоста',
  setTargetAdvice: 'С ним будет видно, переплатили в этот день или уложились.',
  olderData: 'Ниже — то, что загружено раньше.',

  revenue: 'Выручка',
  cost: 'Себестоимость',
  foodCost: 'Фудкост',
  overspend: 'Переплата',
  lessThanPlanned: 'Меньше плана на',
  target: 'план',
  targetOfDay: 'План фудкоста',
  calculating: 'Считаем…',
  calculatingWhy: 'Обычно это занимает несколько секунд. Страница обновится сама.',
  unknown: 'Неизвестна',
  incomplete: 'неполный',
  withoutCost: 'Фудкост неполный: выручка без себестоимости —',
  onlyKnown: 'В переплате только блюда с известной себестоимостью.',
  whyBelow: 'Чего не хватает остальным, написано у каждого блюда ниже.',
  whyAllBelow: 'Чего не хватает, написано у каждого блюда ниже.',
  oneOpen: 'Смена ещё открыта, цифры могут вырасти.',
  manyOpen: 'Не все смены закрыты, цифры могут вырасти.',

  /** Before the formula. */
  overspentBecause: 'Переплата — это себестоимость минус план:',
  savedBecause: 'Уложились в план. Себестоимость минус план:',
  of: 'от',
  dearerOne: 'Подорожало:',
  dearerMany: 'Подорожали:',
  toCost: 'к себестоимости',

  dishes: 'Блюда',
  dishesAdvice: 'Нажмите на блюдо, чтобы увидеть его продажи.',
  nameless: 'Блюдо без названия',
  code: 'код',
  writeRecipe: 'Записать рецептуру',
  enterOpening: 'Ввести начальный остаток',
  partlyKnown: 'Если часть порций продали уже с известной себестоимостью, в переплату заведения они вошли.',
  salesLoading: 'Загружаем продажи…',
  salesFailed: 'Продажи не загрузились, пробуем снова. Подождите немного.',
  receipt: 'чек',
  receipts: 'чеки',
  shift: 'смена',
  lastSales: 'Показаны последние продажи:',
  outOf: 'из',
  roundedSales: 'Себестоимость каждой продажи округлена до копеек.',

  items: 'Продукты',
  itemsAdvice: 'Нажмите на продукт, чтобы увидеть, откуда взялась его цена.',
  onlyKnownItems: 'Здесь только то, что ушло на блюда с известной себестоимостью.',
  othersInShift: 'Остальное видно на странице смены.',
  before: '28 дней назад было',
  by: 'по',
  went: 'Ушло:',
  earlierDocuments: 'Есть и более ранние документы',
  inJournal: ', они в «Журнале»',
  noDocuments: 'Документов до этой продажи нет.',

  shifts: 'Смены',
  shiftName: 'Смена',
  open: 'ещё открыта',
  closed: 'закрыта в',
} as const;

export const documentNames: Readonly<Record<BroughtDocument['kind'], string>> = {
  goods_receipt: 'Приёмка',
  stocktake: 'Начальный остаток',
  cooking: 'Приготовление',
};

export const noShiftTexts = {
  heading: 'В этот день смен не было',
  explanation: 'Если заведение работало, откройте «Смены» и проверьте, что касса передала продажи.',
  /** For whoever does not see the shifts. */
  nothingCame: 'Касса не передала за этот день ни одной продажи.',
  openShifts: 'Открыть смены',
} as const;

export const unknownDayTexts = {
  heading: 'Нет такого заведения или такого дня',
  explanation: 'Проверьте адрес или выберите заведение на утреннем экране.',
} as const;

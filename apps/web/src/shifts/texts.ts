import type { Problem } from './problems.ts';

import type { DishProblem } from './ask-shift.ts';

interface NoticeText {
  readonly heading: string;
  readonly explanation: string;
}

/** After a number: 1 чек, 3 чека, 5 чеков. */
export const receiptWords = { one: 'чек', few: 'чека', many: 'чеков' } as const;

/** Around a number of dishes. */
export const notCostedWords = {
  one: { verb: 'Не посчитано', dishes: 'блюдо' },
  few: { verb: 'Не посчитаны', dishes: 'блюда' },
  many: { verb: 'Не посчитано', dishes: 'блюд' },
} as const;

export const pageTexts = {
  heading: 'Смены',
  loading: 'Загружаем смены…',
  shift: 'Смена',
  open: 'Открыта',
  since: 'с',
  closed: 'закрыта в',
  dataOf: 'Данные кассы на',
  triesAt: 'RMS попробует снова в',
  triesNow: 'RMS пробует снова прямо сейчас.',
  olderData: 'Ниже — то, что загружено раньше.',
  revenue: 'Выручка',
  cost: 'Себестоимость',
  foodCost: 'Фудкост',
  calculating: 'Считаем себестоимость…',
  unknownCost: 'Себестоимость неизвестна',
  incomplete: 'Фудкост неполный: выручка без себестоимости —',
} as const;

/** In the place of the number. */
export const costWords = { calculating: 'Считаем…', unknown: 'Неизвестна' } as const;

export const shiftTexts = {
  loading: 'Загружаем смену…',
  all: 'Все смены',
  noPointOfSale: 'Точка продаж неизвестна',
  from: 'с',
  dishes: 'Блюда',
  portions: 'Продано',
  noDishes: 'Продаж в этой смене пока нет.',
  nameless: 'Блюдо без названия',
  code: 'код',
  writeRecipe: 'Записать рецептуру',
  taken: 'Списано со склада',
  corrected: 'Касса исправила смену',
  correctedExplanation: 'Смена уже была закрыта, а потом касса прислала её другой. Выше — то, что действует сейчас.',
  before: 'До этого было',
  /** Below two equal pairs of numbers: they alone would look like a mistake of RMS. */
  sameNumbers: 'Сумма и число чеков те же: касса изменила блюда, время или точку продаж.',
} as const;

export const unknownShift: NoticeText = {
  heading: 'Смена не найдена',
  explanation: 'Проверьте адрес или выберите смену в списке.',
};

/** Why nobody knows what a dish has cost, and what a person can do about it. */
export const dishProblems: Readonly<Record<DishProblem, { readonly name: string; readonly advice: string }>> = {
  unmatched: {
    name: 'Не распознано',
    advice: 'В RMS нет такого блюда. Передайте код тому, кто настраивает систему.',
  },
  no_recipe: {
    name: 'Нет рецептуры',
    advice: 'Запишите её с датой этой смены или раньше. Себестоимость появится, если продукты уже были на складе.',
  },
  no_warehouse: {
    name: 'Склад неизвестен',
    advice: 'RMS не знает, с какого склада продаёт эта касса. Сообщите тому, кто настраивает систему.',
  },
  no_price_yet: {
    name: 'Не было остатка',
    advice:
      'Все порции или их часть продали до того, как продукты на складе посчитали. Если начальный остаток какого-то продукта ещё не введён, введите его. У следующих продаж себестоимость будет.',
  },
};

/** Instead of the general words if it is known what had no price. The names follow the heading. */
export const missingTexts = {
  name: 'Не было на складе:',
  /** Instead of both advices for somebody who cannot follow them. Who does it comes after it. */
  why: 'Когда продавали это блюдо, RMS ещё не знала, сколько стоят его продукты.',
  adviceForOne:
    'Когда продавали это блюдо, RMS ещё не знала цену. Если продукта до сих пор нет на складе, введите начальный остаток: у следующих продаж себестоимость будет.',
  adviceForMany:
    'Когда продавали это блюдо, RMS ещё не знала цен. Если какого-то из этих продуктов до сих пор нет на складе, введите его начальный остаток: у следующих продаж себестоимость будет.',
} as const;

/** Right below an unknown cost. Names follow a colon, so nobody has to decline them. */
export const reasonTexts = {
  noPriceYet: 'На складе не было:',
  noRecipe: 'Нет рецептуры:',
  unmatchedOne: 'RMS не знает блюдо:',
  unmatchedMany: 'RMS не знает блюда:',
  noWarehouse: 'RMS не знает, с какого склада продаёт эта касса',
  several: 'причины ниже',
  more: 'и ещё',
} as const;

/** What a person can do about it. The words of iiko stay out of here: later there will be other tills. */
/** `forOthers`: for everybody else than an owner, if the advice is only for one. */
export const problemTexts: Readonly<Record<Problem, NoticeText & { readonly forOthers?: string }>> = {
  no_free_place: {
    heading: 'В кассе нет свободного места',
    explanation:
      'Касса пускает столько программ, сколько мест в её лицензии, и сейчас все заняты. Закройте программу, которая вам не нужна, или подождите.',
  },
  login_refused: {
    heading: 'Касса не пустила RMS',
    explanation: 'Логин или пароль не подошли, либо им не открыты отчёты. Проверьте пользователя, под которым RMS входит в кассу.',
    forOthers: 'Логин или пароль не подошли, либо им не открыты отчёты. Сообщите тому, кто настраивает систему.',
  },
  till_unavailable: {
    heading: 'Касса не отвечает',
    explanation: 'Проверьте, что сервер кассы включён и подключён к сети.',
  },
  till_answer_wrong: {
    heading: 'Не удалось прочитать ответ кассы',
    explanation:
      'Касса ответила не то, чего ждёт RMS, поэтому часть смен могла остаться без последних продаж. Если это повторяется, сообщите тому, кто настраивает систему.',
  },
  not_saved: {
    heading: 'Не удалось сохранить смены',
    explanation:
      'Касса ответила, но записать новые продажи в базу не получилось. Проверьте, не переполнен ли диск сервера, или сообщите тому, кто настраивает систему.',
  },
};

/** Why there are no shifts yet. */
export const emptyTexts = {
  waiting: {
    heading: 'Смен пока нет',
    explanation: 'RMS как раз спрашивает кассу. Смены появятся здесь через несколько секунд.',
  },
  postponed: {
    heading: 'Смен пока нет',
    explanation: 'RMS ещё не успела спросить кассу. Смены появятся здесь после следующей попытки.',
  },
  ok: {
    heading: 'Смен пока нет',
    explanation: 'За последнюю неделю в кассе не было ни одной. Смены появятся здесь сами вскоре после открытия в кассе.',
  },
  trouble: {
    heading: 'Смен пока нет',
    explanation: 'Они появятся здесь, как только касса ответит.',
  },
  notSaved: {
    heading: 'Смен пока нет',
    explanation: 'Они появятся здесь, как только RMS сможет их записать.',
  },
} as const satisfies Readonly<Record<string, NoticeText>>;

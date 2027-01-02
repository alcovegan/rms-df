import type { NumberProblem } from '@rms/domain';

import { commonRefusals, type FateTexts, quantityMistakes, type RefusalTexts, sendingTexts } from '../forms/texts.ts';

export const cookingTexts = {
  ...sendingTexts,
  heading: 'Приготовление',
  explanation: 'Запишите, сколько заготовки вышло на самом деле. Ингредиенты спишутся по рецептуре.',
  warehouse: 'Склад',
  chooseWarehouse: 'Выберите склад',
  preparation: 'Заготовка',
  choosePreparation: 'Выберите заготовку',
  made: 'Сколько получилось',
  send: 'Приготовить',
  willTake: 'Что спишется',
  bySince: 'По рецептуре, которая действует с',
  forOutput: 'на',
  enterMade: 'Введите, сколько получилось, и здесь появится, сколько нужно.',
  chooseWarehouseFirst: 'Выберите склад, чтобы увидеть, сколько там есть.',
  olderStock: 'Сервер не отвечает, остатки могли измениться.',
  loadingRecipe: 'Загружаем новую рецептуру…',
  waitForRecipe: 'Подождите, сначала придёт новая рецептура',
  needed: 'Нужно',
  available: 'Есть',
  lacking: 'не хватает',
  lackingCount: 'Не хватает ингредиентов:',
  lackingAdvice: 'Сначала запишите приёмку товара или приготовьте недостающую заготовку. Если получилось меньше, исправьте количество.',
  receive: 'Принять товар',
  noRecipe: 'Для этой заготовки сегодня нет рецептуры, поэтому неизвестно, что списать.',
  writeRecipe: 'Сначала запишите её.',
  openRecipes: 'Записать новую рецептуру',
  recorded: 'Приготовлено',
  cost: 'Стоимость',
  taken: 'Списано',
  left: 'Осталось',
  total: 'Всего на складе',
  next: 'Приготовить ещё',
  openStock: 'Открыть склад',
} as const;

export const cookingFate: FateTexts = {
  notSent: 'Ничего не отправлено. Всё введённое осталось, его можно менять. Когда связь вернётся, нажмите «Приготовить» ещё раз.',
  unknown:
    'Неизвестно, записано ли приготовление. Нажмите «Повторить отправку»: повторять безопасно, дважды оно не посчитается. До ответа изменить его нельзя.',
  unknownWithoutForm: 'Отправленное приготовление сохранено в этой вкладке. Когда связь вернётся, его можно будет безопасно повторить.',
};

export const cookingRefusals = {
  ...commonRefusals,
  not_enough: {
    heading: 'Не хватает ингредиентов',
    explanation: 'Ничего не записано. Сначала запишите приёмку товара или исправьте, сколько получилось.',
  },
  recipe_changed: {
    heading: 'Рецептура изменилась',
    explanation: 'Ничего не записано. Проверьте ниже, что спишется теперь, и нажмите «Приготовить» ещё раз.',
  },
  no_recipe: {
    heading: 'Нет рецептуры',
    explanation: 'Ничего не записано. Сначала запишите рецептуру, которая действует сегодня.',
  },
  before_first_stocktake: {
    heading: 'Приготовление раньше начального остатка',
    explanation:
      'Ничего не записано. Начальный остаток заготовки или ингредиента посчитали после того, как вы отправили приготовление. Скорее всего, оно в нём уже учтено, тогда нажмите «Очистить форму». Отправляйте ещё раз, только если готовили после подсчёта.',
  },
  not_found: {
    heading: 'Склада или заготовки больше нет',
    explanation: 'Ничего не записано. Выберите склад и заготовку заново.',
  },
} as const satisfies RefusalTexts;

/** `who`: writes recipes, if the person cannot. */
export function cookingRefusalsFor(who: string | undefined): RefusalTexts {
  return who === undefined ? cookingRefusals : { ...cookingRefusals, no_recipe: { heading: cookingRefusals.no_recipe.heading, explanation: `Ничего не записано. ${who}` } };
}

export const cookingMistakes = {
  warehouse: 'Выберите склад',
  missing: 'Выберите заготовку',
  no_recipe: 'Сегодня для неё нет рецептуры',
} as const;

export const madeMistakes: Readonly<Record<NumberProblem | 'lacking', string>> = {
  ...quantityMistakes,
  missing: 'Введите, сколько получилось',
  lacking: 'На столько ингредиентов нет',
};

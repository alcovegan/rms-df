import { commonRefusals, dayMistakes, type FateTexts, type NoticeText, type RefusalTexts, sendingTexts } from '../forms/texts.ts';
import { GROUP_COMMAND } from '../system/texts.ts';

export const recipesTexts = {
  heading: 'Рецептуры',
  explanation:
    'Из чего кухня делает блюда и заготовки. Себестоимость блюда считается по рецептуре, которая действовала в день смены.',
  dishes: 'Блюда',
  preparations: 'Заготовки',
  noPrice: 'Цены пока нет',
  noDishRecipe: 'Нет рецептуры. Без неё RMS не знает себестоимости блюда.',
  loading: 'Загружаем рецептуры…',
  add: 'Новая рецептура',
  olderData: 'Ниже — то, что загружено раньше.',
  none: 'Нет действующей рецептуры',
  output: 'Получается',
  taken: 'Берём',
  current: 'Действует с',
  future: 'Начнёт действовать с',
  earlier: 'Действовала с',
  others: 'Другие рецептуры:',
} as const;

export const noPreparationsText: NoticeText = {
  heading: 'Сначала нужны заготовки',
  explanation: `В базе нет ни одной заготовки. Выполните в терминале команду ${GROUP_COMMAND}: она создаст учебную группу или добавит в неё недостающее. Страница обновится сама.`,
};

export const noDishesText: NoticeText = {
  heading: 'Блюд пока нет',
  explanation: `Выполните в терминале команду ${GROUP_COMMAND}: она добавит блюда, их цены и рецептуры в учебную группу. Страница обновится сама.`,
};

export const recipeFormTexts = {
  ...sendingTexts,
  heading: 'Новая рецептура',
  explanation: 'Взяли и получилось — разные числа: часть остаётся в кастрюле и на ножах.',
  user: 'Кто записывает',
  preparation: 'Блюдо или заготовка',
  choosePreparation: 'Выберите блюдо или заготовку',
  dishes: 'Блюда',
  preparations: 'Заготовки',
  validFrom: 'Действует с',
  output: 'Сколько получается',
  portions: 'Сколько порций получается',
  ingredients: 'Ингредиенты',
  ingredient: 'Ингредиент',
  chooseIngredient: 'Выберите товар или заготовку',
  taken: 'Сколько взять',
  addIngredient: 'Добавить ингредиент',
  removeIngredient: 'Убрать ингредиент',
  mostIngredients: 'В одной рецептуре не больше 50 ингредиентов.',
  begun: 'Начали с рецептуры, которая действует с',
  begunAdvice: 'Измените только то, что стало другим.',
  leftFrom: 'Ингредиенты остались от другой заготовки:',
  leftFromDish: 'Ингредиенты остались от другого блюда:',
  startAnew: 'Начать заново',
  startWithCurrent: 'Начать с действующей рецептуры',
  send: 'Записать рецептуру',
  asAnother: 'Записать как новую рецептуру',
  recorded: 'Рецептура записана',
  next: 'Записать ещё одну',
  openRecipes: 'Открыть рецептуры',
} as const;

export const recipeFate: FateTexts = {
  notSent: 'Ничего не отправлено. Всё введённое осталось, его можно менять. Когда связь вернётся, нажмите «Записать рецептуру» ещё раз.',
  unknown:
    'Неизвестно, записана ли рецептура. Нажмите «Повторить отправку»: повторять безопасно, дважды она не запишется. До ответа изменить её нельзя.',
  unknownWithoutForm: 'Отправленная рецептура сохранена в этой вкладке. Когда связь вернётся, её можно будет безопасно повторить.',
};

export const recipeRefusals = {
  ...commonRefusals,
  recorded_differently: {
    heading: 'Под этим номером уже записано другое',
    explanation:
      'Так бывает, если страницу открыли в двух вкладках. Посмотрите в рецептурах, нет ли там этой. Если есть, нажмите «Очистить форму». Если нет, запишите её как новую: введённое останется.',
  },
  recipe_in_circle: {
    heading: 'Заготовка получилась бы из самой себя',
    explanation:
      'Ничего не записано. Один из ингредиентов сам готовится из этой заготовки, прямо или через другие, и рецептуры пошли бы по кругу. Уберите его или выберите другой.',
  },
  not_found: {
    heading: 'Блюда, заготовки или ингредиента больше нет',
    explanation: 'Ничего не записано. Выберите их заново.',
  },
} as const satisfies RefusalTexts;

export const recipeMistakes = {
  preparation: 'Выберите блюдо или заготовку',
  missing: 'Выберите ингредиент',
  repeated: 'Этот ингредиент уже есть выше',
  itself: 'Заготовка не может состоять из самой себя',
  ...dayMistakes,
} as const;

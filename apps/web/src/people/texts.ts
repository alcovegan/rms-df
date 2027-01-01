import { formatPhone, LONGEST_PASSWORD, type PasswordProblem, SHORTEST_PASSWORD, type TextProblem } from '@rms/domain';

import { commonRefusals, type FateTexts, type RefusalTexts, sendingTexts } from '../forms/texts.ts';
import { OWNER_COMMAND } from '../system/texts.ts';

const SECONDS_IN_MINUTE = 60;
const plural = new Intl.PluralRules('ru');
const MINUTES: Readonly<Partial<Record<Intl.LDMLPluralRule, string>>> = { one: 'минуту', few: 'минуты' };

/** «Слишком много попыток. Попробуйте через 1 минуту.» */
export function describeWait(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / SECONDS_IN_MINUTE));
  return `Слишком много попыток. Попробуйте через ${minutes} ${MINUTES[plural.select(minutes)] ?? 'минут'}.`;
}

const passwordButtons = { show: 'Показать пароль', hide: 'Скрыть пароль' } as const;

export const signInTexts = {
  ...passwordButtons,
  heading: 'Вход',
  phone: 'Номер телефона',
  password: 'Пароль',
  enter: 'Войти',
  entering: 'Входим…',
  forgotten: 'Забыли пароль? Попросите новую ссылку у владельца.',
  wrong: 'Неверный номер или пароль',
  noPhone: 'Введите номер телефона',
  noPassword: 'Введите пароль',
  again: 'Войдите ещё раз.',
  kept: 'Войдите ещё раз. Введённое сохранено.',
  stays: 'Введённое осталось. Когда связь вернётся, нажмите «Войти» ещё раз.',
} as const;

export const inviteTexts = {
  ...passwordButtons,
  loading: 'Проверяем ссылку…',
  choosePassword: 'придумайте пароль',
  password: 'Пароль',
  hint: `Не короче ${SHORTEST_PASSWORD} знаков`,
  save: 'Сохранить и войти',
  saving: 'Сохраняем…',
  /** The number follows. */
  signInWith: 'Входить вы будете по номеру',
  stays: 'Введённое осталось. Когда связь вернётся, нажмите «Сохранить и войти» ещё раз.',
  over: 'Ссылка больше не работает',
  askForAnother: 'Попросите новую у владельца',
  toSignIn: 'Вход',
} as const;

export function describeOtherPerson(name: string): string {
  return `Сейчас вошёл ${name}. Когда вы сохраните пароль, этот вход закончится.`;
}

export const passwordMistakes: Readonly<Record<PasswordProblem, string>> = {
  too_short: `Не короче ${SHORTEST_PASSWORD} знаков`,
  too_long: `Не длиннее ${LONGEST_PASSWORD} знаков`,
};

export function describeReplaced(name: string): string {
  return `Сейчас вошёл ${name}`;
}
export const replacedExplanation = 'В другой вкладке вошёл другой человек. Введённое раньше не отправлено и ждёт того, кто это вводил.';

/** What waits in a form, in the words of its page. */
const unsentNames: Readonly<Record<string, string>> = {
  goods_receipt: 'приёмка',
  stocktake: 'начальный остаток',
  cooking: 'приготовление',
  stock_count: 'инвентаризация',
  correction: 'исправление цены',
  purchase_order: 'заказ поставщику',
  agreed_price: 'договорная цена',
  recipe: 'рецептура',
  food_cost_target: 'план фудкоста',
  shortage_review: 'разбор недостач',
  price_rise_review: 'разбор подорожаний',
  structure: 'структура группы',
  person: 'сотрудник',
};

/** «Не отправлено: приёмка. Запись дождётся вас в этой вкладке.» */
export function describeUnsent(kinds: readonly string[]): string {
  return `Не отправлено: ${kinds.map((kind) => unsentNames[kind] ?? kind).join(', ')}. Запись дождётся вас в этой вкладке.`;
}

export const meTexts = {
  heading: 'Вы',
  /** For a screen reader, the name follows. */
  mark: 'Вы:',
  noPhone: 'Номера нет',
  employees: 'Сотрудники',
  signOut: 'Выйти',
  signOutAnyway: 'Всё равно выйти',
  signingOut: 'Выходим…',
  stay: 'Остаться',
  notOut: 'Вы ещё не вышли. Когда связь вернётся, нажмите «Выйти» ещё раз.',
} as const;

export const accessNames = { active: 'Может войти', invited: 'Приглашён, ещё не входил', none: 'Входа нет' } as const;

export const employeesTexts = {
  heading: 'Сотрудники',
  explanation: 'Все люди группы: должность, номер и есть ли вход.',
  loading: 'Загружаем список…',
  olderData: 'Ниже — то, что загружено раньше.',
  add: 'Добавить сотрудника',
  correct: 'Исправить',
  give: 'Дать ссылку',
  giveAnother: 'Новая ссылка',
  giving: 'Готовим ссылку…',
  owner: 'владелец в RMS',
  noPhone: 'Номера нет',
  phoneFirst: 'Чтобы дать ссылку, сначала впишите номер.',
  toEmployees: 'К сотрудникам',
} as const;

export const noEmployeesText = {
  heading: 'Людей пока нет',
  explanation: `Первого владельца добавляет команда ${OWNER_COMMAND}.`,
} as const;

export const givingTroubles = {
  'server-down': 'Сервер не отвечает, ссылки нет. Нажмите ещё раз.',
  'database-down': 'База данных недоступна, ссылки нет. Нажмите ещё раз.',
  phone_missing: 'Сначала впишите номер: по нему человек будет входить.',
  owner_only: 'Давать ссылки может только владелец.',
  other: 'Ссылка не получилась. Откройте список ещё раз и попробуйте снова.',
} as const;

export const linkTexts = {
  heading: 'Ссылка для входа',
  scan: 'Пусть человек наведёт на код камеру своего телефона и придумает пароль. Или отправьте ему ссылку.',
  /** What the picture is, for a screen reader. */
  code: 'QR-код со ссылкой для входа',
  copy: 'Скопировать',
  copied: 'Скопировано',
  copyByHand: 'Не получилось. Выделите ссылку и скопируйте её сами.',
  /** The moment follows. */
  until: 'Действует до',
  once: 'Открыть её и задать пароль можно один раз. Кто увидит ссылку, тот и войдёт, поэтому не показывайте её другим.',
  earlierIsOver: 'Прежняя ссылка больше не работает.',
  passwordStays: 'Прежний пароль работает, пока не придуман новый.',
  gone: 'Ссылку показываем только один раз',
  goneExplanation: 'Если она не пригодилась, дайте новую в списке сотрудников. Прежняя тогда перестанет работать.',
} as const;

export const personFormTexts = {
  ...sendingTexts,
  newHeading: 'Новый сотрудник',
  correctionHeading: 'Исправить сотрудника',
  newExplanation: 'После этого появится ссылка, по которой человек придумает себе пароль.',
  name: 'Имя',
  position: 'Должность',
  phone: 'Номер телефона',
  phoneHint: 'По нему человек входит. Можно писать как угодно: 8 (900) 123-45-67.',
  add: 'Добавить и дать ссылку',
  correct: 'Исправить',
  asAnother: 'Добавить как нового',
  unchanged: 'Вы ничего не изменили',
  onlyOwner: 'Добавлять и исправлять людей может только владелец.',
  now: 'Сейчас записано:',
  corrected: 'Исправлено',
  added: 'Добавлено',
  phoneTaken: 'Этот номер уже у другого человека',
} as const;

const textMistakes = { too_long: 'Слишком длинно: можно не больше 100 знаков', unreadable: 'Здесь есть невидимые знаки. Сотрите и наберите заново' } as const;
export const personMistakes: Readonly<Record<'name' | 'position' | 'phone', Partial<Record<TextProblem, string>>>> = {
  name: { ...textMistakes, missing: 'Введите имя' },
  position: { ...textMistakes, missing: 'Введите должность' },
  phone: { missing: 'Введите номер телефона', unreadable: 'Это не похоже на номер. Номер другой страны пишите с «+» и кодом' },
};

export function describePhoneTaken(name: string | undefined): string {
  return name === undefined ? personFormTexts.phoneTaken : `${personFormTexts.phoneTaken}: ${name}`;
}

export const personFate: FateTexts = {
  notSent: 'Не отправлено. Всё введённое на месте, попробуйте ещё раз.',
  unknown: 'Неизвестно, записано ли это. Нажмите «Повторить отправку»: дважды оно не запишется.',
  unknownWithoutForm: 'Неизвестно, записано ли то, что вы отправили. Как только связь вернётся, здесь появится кнопка «Повторить отправку».',
};

export const personRefusals: RefusalTexts = {
  ...commonRefusals,
  recorded_differently: {
    heading: 'Под этим номером уже записан другой человек',
    explanation: 'Так бывает, если страницу открыли в двух вкладках. Посмотрите список сотрудников. Если нужного человека там нет, добавьте его как нового: введённое останется.',
  },
  invalid_request: {
    heading: 'RMS не приняла введённое',
    explanation: 'Ничего не записано. Проверьте поля и отправьте ещё раз. Если не поможет, сообщите тому, кто настраивает систему.',
  },
  not_found: { heading: 'Такого сотрудника нет', explanation: 'Ничего не записано. Вернитесь к списку сотрудников.' },
  owner_only: { heading: 'Это может только владелец', explanation: 'Ничего не записано. Попросите владельца.' },
  changed_meanwhile: {
    heading: 'Пока вы печатали, это исправил кто-то другой',
    explanation: 'Ваше исправление не записано, но осталось в полях. Если нужно именно оно, нажмите «Исправить» ещё раз.',
  },
};

export const unknownPersonTexts = {
  heading: 'Такого сотрудника нет',
  explanation: 'Проверьте адрес или выберите человека в списке.',
} as const;

const entryChanges = {
  name: { changed: 'Имя исправлено', was: 'было', became: 'стало' },
  position: { changed: 'Должность исправлена', was: 'была', became: 'стала' },
  phone: { changed: 'Номер исправлен', was: 'был', became: 'стал' },
} as const;

interface PersonChange {
  readonly field: keyof typeof entryChanges;
  readonly from: string | null;
  readonly to: string | null;
}

/** In the journal: «Имя исправлено: было «Анна», стало «Анна Волкова»». */
export function describePersonChange({ field, from, to }: PersonChange): string {
  const { changed, was, became } = entryChanges[field];
  const show = (text: string) => (field === 'phone' ? formatPhone(text) : `«${text}»`);
  return `${changed}: ${from === null ? 'не было' : `${was} ${show(from)}`}, ${to === null ? 'теперь нет' : `${became} ${show(to)}`}`;
}

export const personEntryTexts = {
  /** A name follows. */
  added: 'Добавлен сотрудник:',
  invited: 'Кому:',
  employee: 'Сотрудник:',
  passwordSet: 'Пароль придуман по ссылке. Прежние входы этого человека закончились.',
  byCommand: 'Командой на сервере',
} as const;

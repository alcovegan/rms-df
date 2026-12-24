import type { Problem } from './problems.ts';

interface NoticeText {
  readonly heading: string;
  readonly explanation: string;
}

/** After a number: 1 чек, 3 чека, 5 чеков. */
export const receiptWords = { one: 'чек', few: 'чека', many: 'чеков' } as const;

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
} as const;

/** What a person can do about it. The words of iiko stay out of here: later there will be other tills. */
export const problemTexts: Readonly<Record<Problem, NoticeText>> = {
  no_free_place: {
    heading: 'В кассе нет свободного места',
    explanation:
      'Касса пускает столько программ, сколько мест в её лицензии, и сейчас все заняты. Закройте программу, которая вам не нужна, или подождите.',
  },
  login_refused: {
    heading: 'Касса не пустила RMS',
    explanation: 'Логин или пароль не подошли, либо им не открыты отчёты. Проверьте пользователя, под которым RMS входит в кассу.',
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

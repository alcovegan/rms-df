import { onOneLine } from './text.ts';

export interface Findings {
  /** Conclusion of the workflow `checks`. */
  readonly checksResult: string;
  readonly protectedFiles: 'clean' | 'offended' | 'unknown';
  readonly offenders: readonly string[];
  /** Branches with their own rules of checking that a pull request is opened into, so its checks prove nothing. */
  readonly distrustedBases: readonly string[];
  /** Tickets that this change edits. */
  readonly touchedTickets: readonly { readonly name: string; readonly isResolved: boolean }[];
  /** How many other tickets have scenarios that nobody runs yet. */
  readonly waitingCount: number;
}

export interface Verdict {
  readonly state: 'success' | 'failure';
  readonly description: string;
}

/** What a change does with tickets comes first: scenarios of an open ticket have not been run. */
function describeTickets({ touchedTickets, waitingCount }: Findings): string[] {
  const namesOf = (isResolved: boolean): string =>
    touchedTickets
      .filter((ticket) => ticket.isResolved === isResolved)
      .map(({ name }) => name)
      .join(', ');
  const open = namesOf(false);
  const resolved = namesOf(true);
  return [
    ...(open === '' ? [] : [`Не закрыт тикет ${open}, его сценарии не запускались`]),
    ...(resolved === '' ? [] : [`Закрыт тикет ${resolved}`]),
    ...(waitingCount === 0 ? [] : [`Сценарии ждут ещё тикетов: ${waitingCount}`]),
  ];
}

/** Limit of GitHub for the description of a commit status. */
const MAX_LENGTH = 140;

function explainFailure(findings: Findings): string | undefined {
  const { checksResult, protectedFiles, offenders, distrustedBases } = findings;
  const [offender] = offenders;
  if (offender !== undefined) {
    const others = offenders.length > 1 ? ` и ещё ${offenders.length - 1}` : '';
    return `Так менять нельзя: ${offender}${others}`;
  }
  if (protectedFiles !== 'clean') return 'Не удалось проверить защищённые файлы, подробности в журнале verdict';
  const [branch] = distrustedBases;
  if (branch !== undefined) return `Запрос открыт в ветку с другими проверками, нужен запрос в main: ${branch}`;
  if (checksResult === 'cancelled') return 'Проверки прерваны';
  if (checksResult !== 'success') return 'Проверки не пройдены, подробности по ссылке';
  return undefined;
}

export function decideVerdict(findings: Findings): Verdict {
  const problem = explainFailure(findings);
  const description = onOneLine(problem ?? ['Проверки пройдены', ...describeTickets(findings)].join('. '));
  return {
    state: problem === undefined ? 'success' : 'failure',
    description: description.length > MAX_LENGTH ? `${description.slice(0, MAX_LENGTH - 1)}…` : description,
  };
}

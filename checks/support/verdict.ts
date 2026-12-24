export interface Findings {
  /** Conclusion of the workflow `checks`. */
  readonly checksResult: string;
  readonly protectedFiles: 'clean' | 'offended' | 'unknown';
  readonly offenders: readonly string[];
  /** Branches with their own rules of checking that a pull request is opened into, so its checks prove nothing. */
  readonly distrustedBases: readonly string[];
  readonly waitingTickets: readonly string[];
}

export interface Verdict {
  readonly state: 'success' | 'failure';
  readonly description: string;
}

/** Limit of GitHub for the description of a commit status. */
const MAX_LENGTH = 140;
const CONTROL_CHARACTERS = /\p{Cc}/gu;

function explainFailure(findings: Findings): string | undefined {
  const { checksResult, protectedFiles, offenders, distrustedBases } = findings;
  const [offender] = offenders;
  if (offender !== undefined) {
    const others = offenders.length > 1 ? ` и ещё ${offenders.length - 1}` : '';
    return `Вместе с кодом нельзя менять: ${offender}${others}`;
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
  const tickets = [...new Set(findings.waitingTickets)];
  const success =
    tickets.length === 0
      ? 'Все проверки пройдены'
      : `Проверки пройдены. Сценарии ждут своих тикетов: ${tickets.join(', ')}`;
  const description = (problem ?? success).replaceAll(CONTROL_CHARACTERS, '?');
  return {
    state: problem === undefined ? 'success' : 'failure',
    description: description.length > MAX_LENGTH ? `${description.slice(0, MAX_LENGTH - 1)}…` : description,
  };
}

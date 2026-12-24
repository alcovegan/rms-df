import { isTicket } from './protection.ts';
import type { SortedScenarios } from './scenario-folders.ts';
import { hasEmptyBox, hasTickedBox, isResolved, readStatus } from './ticket-text.ts';
import type { Tree } from './tree.ts';

/** The words of docs/agents/triage-labels.md, and what an agent sets while and after working on a ticket. */
const STATUSES = ['needs-triage', 'needs-info', 'ready-for-agent', 'ready-for-human', 'wontfix', 'claimed', 'resolved'];
/** The text of a ticket is protected, so the author of the code cannot add this line. */
const REASON_FOR_NO_SCENARIOS = /^(\*\*Без сценариев:\*\*|Без сценариев:)[ \t]*\S/m;

function findProblem(ticket: string, hasScenarios: boolean): string | undefined {
  const status = readStatus(ticket);
  if (status === undefined) return `нет строки «Status: …» с одним словом: ${STATUSES.join(', ')}`;
  if (!STATUSES.includes(status)) return `неизвестный статус «${status}», бывают: ${STATUSES.join(', ')}`;
  if (!isResolved(ticket)) {
    const isDone = hasTickedBox(ticket) && !hasEmptyBox(ticket);
    return isDone ? 'все критерии отмечены, а тикет не закрыт: поставьте Status: resolved' : undefined;
  }
  if (hasEmptyBox(ticket)) return 'тикет закрыт, а отмечены не все критерии';
  if (hasScenarios || REASON_FOR_NO_SCENARIOS.test(ticket)) return undefined;
  return 'тикет закрыт, а сценариев к нему нет. Нужны сценарии или строка «Без сценариев: <причина>»';
}

/** Tickets that say one thing and mean another: their scenarios would silently not be run. */
export function findTicketProblems(tree: Tree, { inForce, waiting }: SortedScenarios): string[] {
  const withScenarios = [...inForce, ...waiting].map(({ feature, ticket }) => `.scratch/${feature}/issues/${ticket}-`);
  return [...tree.files].filter(isTicket).flatMap((path) => {
    const problem = findProblem(tree.read(path), withScenarios.some((start) => path.startsWith(start)));
    return problem === undefined ? [] : [`${path}: ${problem}`];
  });
}

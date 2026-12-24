const STATUS_LINE = /^(\*\*Status:\*\*|Status:)[ \t]*([a-z-]+)[ \t]*$/m;
const CRITERION_MARK = /^(\s*[-*] )\[[ xX]\](?= )/gm;

export function isResolved(ticket: string): boolean {
  return STATUS_LINE.exec(ticket)?.[2] === 'resolved';
}

/** The text without the parts that show progress. The status has to be one word, or anything could be written there. */
function withoutProgress(ticket: string): string {
  return ticket.replace(STATUS_LINE, '$1').replaceAll(CRITERION_MARK, '$1[ ]');
}

/** Whether the versions of a ticket differ only in marked criteria and the status. */
export function hasOnlyProgressEdits(before: string, after: string): boolean {
  return withoutProgress(before) === withoutProgress(after);
}

const STATUS_LINE = /^(\*\*Status:\*\*|Status:)[ \t]*([a-z-]+)[ \t]*$/m;
const CRITERION_MARK = /^(\s*[-*] )\[[ xX]\](?= )/gm;
const EMPTY_BOX = /^\s*[-*] \[ \] /m;
const TICKED_BOX = /^\s*[-*] \[[xX]\] /m;

/** The word after "Status:", or nothing if there is no such line or more than one word in it. */
export function readStatus(ticket: string): string | undefined {
  return STATUS_LINE.exec(ticket)?.[2];
}

export function isResolved(ticket: string): boolean {
  return readStatus(ticket) === 'resolved';
}

export function hasEmptyBox(ticket: string): boolean {
  return EMPTY_BOX.test(ticket);
}

export function hasTickedBox(ticket: string): boolean {
  return TICKED_BOX.test(ticket);
}

/** The text without the parts that show progress. The status has to be one word, or anything could be written there. */
function withoutProgress(ticket: string): string {
  return ticket.replace(STATUS_LINE, '$1').replaceAll(CRITERION_MARK, '$1[ ]');
}

/** Whether the versions of a ticket differ only in marked criteria and the status. */
export function hasOnlyProgressEdits(before: string, after: string): boolean {
  return withoutProgress(before) === withoutProgress(after);
}

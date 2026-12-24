const CONTROL_CHARACTERS = /\p{Cc}/gu;

/** Names of files and branches come from the change and may contain anything, also a line break. */
export function onOneLine(text: string): string {
  return text.replaceAll(CONTROL_CHARACTERS, '?');
}

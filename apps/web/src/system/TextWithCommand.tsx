import { COMMANDS } from './texts.ts';

const COMMAND = new RegExp(`(${COMMANDS.join('|')})`);

/** The command to type stands out and is never broken between two lines. */
export function TextWithCommand({ text }: { readonly text: string }) {
  // A part of the text may repeat, but its place in it does not.
  return text.split(COMMAND).map((part, place) =>
    COMMANDS.includes(part) ? (
      <code key={place} className="font-mono text-[0.95em] font-medium whitespace-nowrap">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

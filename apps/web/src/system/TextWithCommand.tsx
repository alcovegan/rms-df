import { START_COMMAND } from './texts.ts';

/** The command to type stands out and is never broken between two lines. */
export function TextWithCommand({ text }: { readonly text: string }) {
  const [before, ...after] = text.split(START_COMMAND);
  return (
    <>
      {before}
      {after.length > 0 && <code className="font-mono text-[0.95em] font-medium whitespace-nowrap">{START_COMMAND}</code>}
      {after.join(START_COMMAND)}
    </>
  );
}

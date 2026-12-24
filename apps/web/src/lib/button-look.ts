/** Buttons and links that look like them: large enough for a thumb. A disabled one keeps its contrast. */
const SHAPE =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 text-base font-medium whitespace-nowrap transition-colors';

export const mainButton = `${SHAPE} bg-foreground text-background hover:bg-foreground/85 disabled:bg-border disabled:text-foreground`;
export const secondButton = `${SHAPE} bg-card text-foreground ring-1 ring-border hover:bg-muted`;

import { ChevronDown } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';

import { cn } from '@/lib/utils.ts';

interface OpenableProps {
  /** Inside of the button. */
  readonly row: ReactNode;
  /** Between the button and what it opens, for example a link: a button cannot have one inside. */
  readonly below?: ReactNode;
  /** Only asked for once somebody has opened the row. */
  readonly children: () => ReactNode;
}

/** A row of a list that opens to what it is made of. */
export function Openable({ row, below, children }: OpenableProps) {
  const [isOpen, setOpen] = useState(false);
  const id = useId();
  return (
    <li className="not-first:border-t">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => setOpen(!isOpen)}
        className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_1.25rem] items-center gap-x-3 rounded-2xl px-3 py-3 text-left hover:bg-muted"
      >
        {row}
        <ChevronDown aria-hidden className={cn('size-5 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
      </button>
      {below}
      <div id={id} className={cn(isOpen && 'mx-3 mb-3 rounded-2xl bg-muted px-4 py-2')}>
        {isOpen && children()}
      </div>
    </li>
  );
}

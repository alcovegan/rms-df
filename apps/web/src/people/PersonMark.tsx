import { ME_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { cn } from '@/lib/utils.ts';
import { initialsOf, type Person } from '@/session/person.ts';

import { meTexts } from './texts.ts';

const ROUND = 'flex size-11 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold tracking-tight';

/** Says at a glance whose phone this is right now. */
export function PersonMark({ person, isCurrent, className }: { readonly person: Person; readonly isCurrent: boolean; readonly className?: string }) {
  return (
    <AppLink
      href={ME_ADDRESS}
      aria-label={`${meTexts.mark} ${person.name}`}
      aria-current={isCurrent ? 'page' : undefined}
      className={cn(ROUND, 'transition-colors', isCurrent ? 'bg-foreground text-background' : 'bg-hero text-hero-foreground hover:bg-hero/80', className)}
    >
      {initialsOf(person.name)}
    </AppLink>
  );
}

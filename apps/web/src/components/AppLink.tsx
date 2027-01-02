import type { ComponentProps, MouseEvent, ReactNode } from 'react';

import type { Where } from '@/session/person-context.ts';
import { openAddress } from '@/use-address.ts';
import { useOpens } from '@/use-opens.ts';

interface AppLinkProps extends ComponentProps<'a'> {
  readonly href: string;
  /** The venue of what it is about, unless the address names it. Undefined if it is about no certain one. */
  readonly where?: Where;
  /** In its place for whoever cannot open the page. Nothing if it is left out. */
  readonly instead?: ReactNode;
}

/**
 * A link to another page of RMS: opens it without loading the whole interface again. Whoever may not open that page does not see the
 * link, see `pages.ts`.
 */
export function AppLink({ href, where, instead, children, ...props }: AppLinkProps) {
  const opens = useOpens();
  if (!opens(href, where)) return instead;
  const open = (event: MouseEvent): void => {
    // The browser itself opens a new tab or a new window.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openAddress(href);
  };
  return (
    <a {...props} href={href} onClick={open}>
      {children}
    </a>
  );
}

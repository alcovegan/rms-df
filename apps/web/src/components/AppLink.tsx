import type { ComponentProps, MouseEvent } from 'react';

import { openAddress } from '@/use-address.ts';

/** A link to another page of RMS: opens it without loading the whole interface again. */
export function AppLink({ href, children, ...props }: ComponentProps<'a'> & { readonly href: string }) {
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

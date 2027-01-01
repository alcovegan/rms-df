import { ArrowLeft } from 'lucide-react';

import { AppLink } from '@/components/AppLink.tsx';

/** Above the heading: one level up. A name of a hundred letters takes several lines. */
export function BackLink({ href, children }: { readonly href: string; readonly children: string }) {
  return (
    <AppLink href={href} className="ml-1 inline-flex min-h-11 max-w-full items-center gap-1.5 px-1 text-[15px] font-medium text-muted-foreground hover:text-foreground">
      <ArrowLeft aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </AppLink>
  );
}

import type { ComponentType, MouseEvent } from 'react';

import { SHIFTS_ADDRESS, SYSTEM_ADDRESS } from '@/addresses.ts';
import { cn } from '@/lib/utils.ts';
import { ShiftsPage } from '@/shifts/ShiftsPage.tsx';
import { SystemPage } from '@/system/SystemPage.tsx';

import { appTexts } from './texts.ts';
import { openAddress, useAddress } from './use-address.ts';

interface AppPage {
  readonly address: string;
  readonly name: string;
  readonly Page: ComponentType;
}

const SYSTEM: AppPage = { address: SYSTEM_ADDRESS, name: appTexts.system, Page: SystemPage };
const PAGES: readonly AppPage[] = [{ address: SHIFTS_ADDRESS, name: appTexts.shifts, Page: ShiftsPage }, SYSTEM];

export function App() {
  const address = useAddress();
  const { name, Page } = PAGES.find((page) => page.address === address) ?? SYSTEM;

  return (
    <div className="mx-auto flex min-h-dvh max-w-4xl flex-col px-4 sm:px-6">
      <title>{`${name} — ${appTexts.product}`}</title>
      <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-3 sm:py-5">
        <p className="px-2 text-lg font-semibold tracking-tight">{appTexts.product}</p>
        <nav aria-label={appTexts.navigation} className="flex gap-0.5 sm:gap-1">
          {PAGES.map((page) => (
            <PageLink key={page.address} page={page} isCurrent={page.name === name} />
          ))}
        </nav>
      </header>
      <Page />
    </div>
  );
}

function PageLink({ page: { address, name }, isCurrent }: { readonly page: AppPage; readonly isCurrent: boolean }) {
  const open = (event: MouseEvent): void => {
    // The browser itself opens a new tab or a new window.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openAddress(address);
  };
  return (
    <a
      href={address}
      onClick={open}
      aria-current={isCurrent ? 'page' : undefined}
      className={cn(
        'flex min-h-11 items-center rounded-full px-3.5 text-[15px] sm:px-4 font-medium whitespace-nowrap transition-colors',
        isCurrent ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-card hover:text-foreground',
      )}
    >
      {name}
    </a>
  );
}

import { Activity } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';

import {
  JOURNAL_ADDRESS,
  OPENING_ADDRESS,
  RECEIPT_ADDRESS,
  SHIFTS_ADDRESS,
  STOCK_ADDRESS,
  SYSTEM_ADDRESS,
} from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { JournalPage } from '@/journal/JournalPage.tsx';
import { cn } from '@/lib/utils.ts';
import { ShiftsPage } from '@/shifts/ShiftsPage.tsx';
import { OpeningPage, ReceiptPage } from '@/stock/DocumentPage.tsx';
import { StockPage } from '@/stock/StockPage.tsx';
import { SystemPage } from '@/system/SystemPage.tsx';

import { appTexts } from './texts.ts';
import { useAddress } from './use-address.ts';

interface AppPage {
  readonly address: string;
  readonly name: string;
  readonly Page: ComponentType;
}

const SYSTEM: AppPage = { address: SYSTEM_ADDRESS, name: appTexts.system, Page: SystemPage };
/** Pages of the navigation. */
const MAIN_PAGES: readonly AppPage[] = [
  { address: STOCK_ADDRESS, name: appTexts.stock, Page: StockPage },
  { address: JOURNAL_ADDRESS, name: appTexts.journal, Page: JournalPage },
  { address: SHIFTS_ADDRESS, name: appTexts.shifts, Page: ShiftsPage },
  SYSTEM,
];
const PAGES: readonly AppPage[] = [
  ...MAIN_PAGES,
  { address: RECEIPT_ADDRESS, name: appTexts.receipt, Page: ReceiptPage },
  { address: OPENING_ADDRESS, name: appTexts.opening, Page: OpeningPage },
];

export function App() {
  const address = useAddress();
  const { address: current, name, Page } = PAGES.find((page) => page.address === address) ?? SYSTEM;

  return (
    <div className="mx-auto flex min-h-dvh max-w-4xl flex-col px-4 sm:px-6">
      <title>{`${name} — ${appTexts.product}`}</title>
      <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-3 sm:py-5">
        <p className="px-2 text-lg font-semibold tracking-tight">{appTexts.product}</p>
        <nav aria-label={appTexts.navigation} className="flex gap-0.5 sm:gap-1">
          {MAIN_PAGES.map((page) => (
            <PageLink key={page.address} page={page} current={current}>
              {page === SYSTEM ? <SystemName /> : page.name}
            </PageLink>
          ))}
        </nav>
      </header>
      <Page />
    </div>
  );
}

/** The longest name and the least needed one: on a phone only a sign of it fits in. */
function SystemName() {
  return (
    <>
      <Activity aria-hidden className="size-5 sm:hidden" />
      <span className="max-sm:sr-only">{appTexts.system}</span>
    </>
  );
}

interface PageLinkProps {
  readonly page: AppPage;
  /** The address of the open page. */
  readonly current: string;
  readonly children: ReactNode;
}

function PageLink({ page: { address }, current, children }: PageLinkProps) {
  // The forms of documents belong to the stock.
  const isInside = current.startsWith(`${address}/`);
  const isCurrent = current === address;
  return (
    <AppLink
      href={address}
      aria-current={isCurrent ? 'page' : isInside || undefined}
      className={cn(
        'flex min-h-11 items-center rounded-full px-3.5 text-[15px] sm:px-4 font-medium whitespace-nowrap transition-colors',
        isCurrent || isInside ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-card hover:text-foreground',
      )}
    >
      {children}
    </AppLink>
  );
}

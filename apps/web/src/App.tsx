import { Activity } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';

import {
  AGREED_PRICE_ADDRESS,
  BRANDS_ADDRESS,
  CITIES_ADDRESS,
  COOKING_ADDRESS,
  CORRECTION_ADDRESS,
  COUNT_ADDRESS,
  JOURNAL_ADDRESS,
  MORNING_ADDRESS,
  NEW_ORDER_ADDRESS,
  NEW_RECIPE_ADDRESS,
  OPENING_ADDRESS,
  type PageOfPart,
  partInAddress,
  partPageInAddress,
  PRICE_RISES_ADDRESS,
  PURCHASES_ADDRESS,
  RECEIPT_ADDRESS,
  RECIPES_ADDRESS,
  SHIFTS_ADDRESS,
  SHORTAGES_ADDRESS,
  STOCK_ADDRESS,
  STRUCTURE_ADDRESS,
  SYSTEM_ADDRESS,
  venueInAddress,
  VENUES_ADDRESS,
} from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { CookingPage } from '@/cooking/CookingPage.tsx';
import { CorrectionPage } from '@/correction/CorrectionPage.tsx';
import { CountPage } from '@/count/CountPage.tsx';
import { CountResultPage } from '@/count/CountResultPage.tsx';
import { JournalPage } from '@/journal/JournalPage.tsx';
import { cn } from '@/lib/utils.ts';
import { MorningPage } from '@/morning/MorningPage.tsx';
import { PartMorningPage } from '@/morning/PartMorningPage.tsx';
import { PlanPage } from '@/plan/PlanPage.tsx';
import { OrderPage } from '@/purchases/OrderPage.tsx';
import { PricePage } from '@/purchases/PricePage.tsx';
import { PurchasesPage } from '@/purchases/PurchasesPage.tsx';
import { NewRecipePage } from '@/recipes/NewRecipePage.tsx';
import { RecipesPage } from '@/recipes/RecipesPage.tsx';
import { ShiftPage } from '@/shifts/ShiftPage.tsx';
import { ShiftsPage } from '@/shifts/ShiftsPage.tsx';
import { PartShortagesPage, ShortagesPage } from '@/shortages/ShortagesPage.tsx';
import { OpeningPage, ReceiptPage } from '@/stock/DocumentPage.tsx';
import { StockPage } from '@/stock/StockPage.tsx';
import { StructureFormPage } from '@/structure/StructureFormPage.tsx';
import { StructurePage } from '@/structure/StructurePage.tsx';
import { correctionHeadings, newHeadings } from '@/structure/texts.ts';
import { SystemPage } from '@/system/SystemPage.tsx';
import { PartPriceRisesPage, PriceRisesPage } from '@/to-deal-with/PriceRisesPage.tsx';
import { VenueDayPage } from '@/venue-day/VenueDayPage.tsx';

import { appTexts } from './texts.ts';
import { useAddress } from './use-address.ts';

interface AppPage {
  readonly address: string;
  readonly name: string;
  readonly Page: ComponentType;
}

const MORNING: AppPage = { address: MORNING_ADDRESS, name: appTexts.morning, Page: MorningPage };
const SYSTEM: AppPage = { address: SYSTEM_ADDRESS, name: appTexts.system, Page: SystemPage };
/** Pages of the navigation. */
const MAIN_PAGES: readonly AppPage[] = [
  MORNING,
  { address: STOCK_ADDRESS, name: appTexts.stock, Page: StockPage },
  { address: RECIPES_ADDRESS, name: appTexts.recipes, Page: RecipesPage },
  { address: JOURNAL_ADDRESS, name: appTexts.journal, Page: JournalPage },
  { address: SHIFTS_ADDRESS, name: appTexts.shifts, Page: ShiftsPage },
  SYSTEM,
];
const PAGES: readonly AppPage[] = [
  ...MAIN_PAGES,
  { address: STRUCTURE_ADDRESS, name: appTexts.structure, Page: StructurePage },
  { address: SHORTAGES_ADDRESS, name: appTexts.shortages, Page: ShortagesPage },
  { address: PRICE_RISES_ADDRESS, name: appTexts.priceRises, Page: PriceRisesPage },
  { address: RECEIPT_ADDRESS, name: appTexts.receipt, Page: ReceiptPage },
  { address: OPENING_ADDRESS, name: appTexts.opening, Page: OpeningPage },
  { address: COOKING_ADDRESS, name: appTexts.cooking, Page: CookingPage },
  { address: COUNT_ADDRESS, name: appTexts.count, Page: CountPage },
  { address: PURCHASES_ADDRESS, name: appTexts.purchases, Page: PurchasesPage },
  { address: NEW_ORDER_ADDRESS, name: appTexts.newOrder, Page: OrderPage },
  { address: AGREED_PRICE_ADDRESS, name: appTexts.agreedPrice, Page: PricePage },
  { address: NEW_RECIPE_ADDRESS, name: appTexts.newRecipe, Page: NewRecipePage },
];
/** Every document, every count and every shift has an address of its own there: the id follows. */
const PAGES_OF_ONE: readonly AppPage[] = [
  { address: CORRECTION_ADDRESS, name: appTexts.correction, Page: CorrectionPage },
  { address: COUNT_ADDRESS, name: appTexts.countResult, Page: CountResultPage },
  { address: SHIFTS_ADDRESS, name: appTexts.shift, Page: ShiftPage },
];

/** Both have the id of a venue in the middle of their address. */
const PLAN: AppPage = { address: VENUES_ADDRESS, name: appTexts.plan, Page: PlanPage };
const VENUE_DAY: AppPage = { address: VENUES_ADDRESS, name: appTexts.venueDay, Page: VenueDayPage };

/** The address of each of them begins with the city or with the brands that it is about. */
const PAGES_OF_PART: Readonly<Record<PageOfPart, Pick<AppPage, 'name' | 'Page'>>> = {
  morning: { name: appTexts.morning, Page: PartMorningPage },
  shortages: { name: appTexts.shortages, Page: PartShortagesPage },
  'price-rises': { name: appTexts.priceRises, Page: PartPriceRisesPage },
};

function findPage(address: string): AppPage {
  const partOfGroup = partPageInAddress(address);
  if (partOfGroup) return { address: partOfGroup.grouping === 'city' ? CITIES_ADDRESS : BRANDS_ADDRESS, ...PAGES_OF_PART[partOfGroup.page] };
  const venue = venueInAddress(address);
  if (venue) return venue.isPlan ? PLAN : VENUE_DAY;
  const part = partInAddress(address);
  if (part) return { address: STRUCTURE_ADDRESS, name: (part.id === undefined ? newHeadings : correctionHeadings)[part.kind], Page: StructureFormPage };
  const isInside = (page: AppPage) => address.startsWith(`${page.address}/`);
  return PAGES.find((page) => page.address === address) ?? PAGES_OF_ONE.find(isInside) ?? SYSTEM;
}

/**
 * The frame of every page. It alone decides how wide a page is: the content stands exactly below the header, so pages set
 * no width of their own, see docs/conventions.md.
 */
export function App() {
  const { address: current, name, Page } = findPage(useAddress());

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-4 sm:px-6">
      <title>{`${name} — ${appTexts.product}`}</title>
      {/* On a phone the morning and the sign of the system stand beside the name of the product, so the other names fit in. */}
      <header className="relative flex flex-col gap-1 pt-1 pb-2 md:flex-row md:items-center md:justify-between md:py-5">
        <p className="flex min-h-11 items-center px-2 text-lg font-semibold tracking-tight">{appTexts.product}</p>
        <nav aria-label={appTexts.navigation} className="flex justify-between gap-0.5 md:gap-1">
          {MAIN_PAGES.map((page) => (
            <PageLink key={page.address} page={page} current={current}>
              {page === SYSTEM ? <SystemName /> : page.name}
            </PageLink>
          ))}
        </nav>
      </header>
      {/* The bar of a form stands at the lower edge itself. */}
      <main className="flex flex-1 flex-col gap-3 pb-12 has-[[data-action-bar]]:pb-0 sm:gap-4">
        <Page />
      </main>
    </div>
  );
}

/** The longest name and the least needed one: on a phone only a sign of it fits in. */
function SystemName() {
  return (
    <>
      <Activity aria-hidden className="size-5 md:hidden" />
      <span className="max-md:sr-only">{appTexts.system}</span>
    </>
  );
}

interface PageLinkProps {
  readonly page: AppPage;
  /** The address of the open page. */
  readonly current: string;
  readonly children: ReactNode;
}

function PageLink({ page, current, children }: PageLinkProps) {
  const { address } = page;
  // The forms of documents belong to the stock, a new recipe to the recipes, a shift to the shifts, a city, a brand,
  // a venue, the shortages, the dearer goods and the structure of the group to the morning.
  // The purchases have no place of their own here: at 360 px there is no room for one more name, and the way to them begins
  // on the page of the stock.
  const isInside = current.startsWith(`${address}/`) || (address === STOCK_ADDRESS && current.startsWith(PURCHASES_ADDRESS)) || (page === MORNING && [CITIES_ADDRESS, BRANDS_ADDRESS, VENUES_ADDRESS, SHORTAGES_ADDRESS, PRICE_RISES_ADDRESS, STRUCTURE_ADDRESS].includes(current));
  const isCurrent = current === address;
  return (
    <AppLink
      href={address}
      aria-current={isCurrent ? 'page' : isInside || undefined}
      className={cn(
        'flex min-h-11 min-w-11 items-center justify-center rounded-full px-2.5 text-[15px] font-medium whitespace-nowrap transition-colors md:px-3 lg:px-4',
        page === MORNING && 'max-md:absolute max-md:top-1 max-md:left-16',
        page === SYSTEM && 'max-md:absolute max-md:top-1 max-md:right-0',
        isCurrent || isInside ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-card hover:text-foreground',
      )}
    >
      {children}
    </AppLink>
  );
}

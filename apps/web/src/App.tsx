import { Activity } from 'lucide-react';
import { type ComponentType, type ReactNode, useEffect } from 'react';

import {
  AGREED_PRICE_ADDRESS,
  BRANDS_ADDRESS,
  CITIES_ADDRESS,
  COOKING_ADDRESS,
  CORRECTION_ADDRESS,
  COUNT_ADDRESS,
  employeeInAddress,
  EMPLOYEES_ADDRESS,
  INVITE_ADDRESS,
  JOURNAL_ADDRESS,
  ME_ADDRESS,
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
  SIGN_IN_ADDRESS,
  STOCK_ADDRESS,
  STRUCTURE_ADDRESS,
  SYSTEM_ADDRESS,
  venueInAddress,
  VENUES_ADDRESS,
} from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { CookingPage } from '@/cooking/CookingPage.tsx';
import { CorrectionPage } from '@/correction/CorrectionPage.tsx';
import { CountPage } from '@/count/CountPage.tsx';
import { CountResultPage } from '@/count/CountResultPage.tsx';
import { JournalPage } from '@/journal/JournalPage.tsx';
import { cn } from '@/lib/utils.ts';
import { MorningPage } from '@/morning/MorningPage.tsx';
import { PartMorningPage } from '@/morning/PartMorningPage.tsx';
import { EmployeePage } from '@/people/EmployeePage.tsx';
import { EmployeesPage } from '@/people/EmployeesPage.tsx';
import { InvitePage } from '@/people/InvitePage.tsx';
import { MePage } from '@/people/MePage.tsx';
import { PersonMark } from '@/people/PersonMark.tsx';
import { ReplacedNotice } from '@/people/ReplacedNotice.tsx';
import { SignInPage } from '@/people/SignInPage.tsx';
import { PlanPage } from '@/plan/PlanPage.tsx';
import { OrderPage } from '@/purchases/OrderPage.tsx';
import { PricePage } from '@/purchases/PricePage.tsx';
import { PurchasesPage } from '@/purchases/PurchasesPage.tsx';
import { NewRecipePage } from '@/recipes/NewRecipePage.tsx';
import { RecipesPage } from '@/recipes/RecipesPage.tsx';
import type { SessionState } from '@/session/session.ts';
import { session, useSession } from '@/session/use-session.ts';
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
  { address: ME_ADDRESS, name: appTexts.me, Page: MePage },
  { address: EMPLOYEES_ADDRESS, name: appTexts.employees, Page: EmployeesPage },
  // TEMPORARY, ticket 18, step C: whoever is signed in already sees who they are there.
  { address: SIGN_IN_ADDRESS, name: appTexts.me, Page: MePage },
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
  if (employeeInAddress(address)) return { address: EMPLOYEES_ADDRESS, name: appTexts.employees, Page: EmployeePage };
  const isInside = (page: AppPage) => address.startsWith(`${page.address}/`);
  return PAGES.find((page) => page.address === address) ?? PAGES_OF_ONE.find(isInside) ?? SYSTEM;
}

/**
 * Whether «Вход» stands in the place of the page. TEMPORARY, ticket 18, step C: then it does for everybody who is not signed in,
 * and until then only if they want to or if their session has just ended.
 */
function needsSigningIn({ person, ended }: SessionState, address: string): boolean {
  return !person && (ended !== undefined || address === SIGN_IN_ADDRESS);
}

/** Shows every page only to the person who is signed in, and «Вход» to everybody else. */
export function App() {
  const state = useSession();
  const { isSettled, hasReplaced, ended, trouble } = state;
  // Until the server has confirmed it, nobody is shown whom the page remembers.
  const person = isSettled ? state.person : undefined;
  const address = useAddress();
  // Whoever goes on to another page has read it.
  useEffect(() => session.forgetReplaced, [address]);

  if (address === INVITE_ADDRESS) {
    return (
      <Frame title={appTexts.invite}>
        <InvitePage />
      </Frame>
    );
  }
  if (isSettled && needsSigningIn(state, address)) {
    return (
      <Frame title={appTexts.signIn}>
        <SignInPage ended={ended} trouble={trouble} />
      </Frame>
    );
  }
  const { address: current, name, Page } = findPage(address);
  const isOwnPage = current === ME_ADDRESS || current === EMPLOYEES_ADDRESS;
  return (
    <Frame title={name} navigation={<Navigation current={current} hasMark={person !== undefined} />} mark={person && <PersonMark person={person} isCurrent={isOwnPage} className="max-md:absolute max-md:top-1 max-md:right-0" />}>
      {person && hasReplaced && <ReplacedNotice key={`replaced by ${person.id}`} name={person.name} />}
      {/* Another person is another page: nothing that somebody has typed or opened may stay for the next one. */}
      {isSettled ? <Page key={person?.id ?? ''} /> : <LoadingCard text={appTexts.loading} />}
    </Frame>
  );
}

interface FrameProps {
  readonly title: string;
  readonly navigation?: ReactNode;
  readonly mark?: ReactNode;
  readonly children: ReactNode;
}

/**
 * The frame of every page. It alone decides how wide a page is: the content stands exactly below the header, so pages set
 * no width of their own, see docs/conventions.md.
 */
function Frame({ title, navigation, mark, children }: FrameProps) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-4 sm:px-6">
      <title>{`${title} — ${appTexts.product}`}</title>
      {/* On a phone the morning, the sign of the system and the mark of the person stand beside the name of the product, so the other names fit in. */}
      <header className="relative flex flex-col gap-1 pt-1 pb-2 md:flex-row md:items-center md:gap-3 md:py-5">
        <p className="flex min-h-11 items-center px-2 text-lg font-semibold tracking-tight md:mr-auto">{appTexts.product}</p>
        {navigation}
        {mark}
      </header>
      {/* The bar of a form stands at the lower edge itself. */}
      <main className="flex flex-1 flex-col gap-3 pb-12 has-[[data-action-bar]]:pb-0 sm:gap-4">{children}</main>
    </div>
  );
}

function Navigation({ current, hasMark }: { readonly current: string; readonly hasMark: boolean }) {
  return (
    <nav aria-label={appTexts.navigation} className="flex justify-between gap-0.5 md:gap-1">
      {MAIN_PAGES.map((page) => (
        <PageLink key={page.address} page={page} current={current} hasMark={hasMark}>
          {page === SYSTEM ? <SystemName /> : page.name}
        </PageLink>
      ))}
    </nav>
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
  /** TEMPORARY, ticket 18, step C: always. The mark of the person takes the end of the line. */
  readonly hasMark: boolean;
  readonly children: ReactNode;
}

function PageLink({ page, current, hasMark, children }: PageLinkProps) {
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
        page === SYSTEM && cn('max-md:absolute max-md:top-1', hasMark ? 'max-md:right-12' : 'max-md:right-0'),
        isCurrent || isInside ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-card hover:text-foreground',
      )}
    >
      {children}
    </AppLink>
  );
}

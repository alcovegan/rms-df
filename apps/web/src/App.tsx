import { Activity } from 'lucide-react';
import { type ComponentType, type ReactNode, useEffect, useState } from 'react';

import { INVITE_ADDRESS, MORNING_ADDRESS, partInAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { CookingPage } from '@/cooking/CookingPage.tsx';
import { CorrectionPage } from '@/correction/CorrectionPage.tsx';
import { CountPage } from '@/count/CountPage.tsx';
import { CountResultPage } from '@/count/CountResultPage.tsx';
import { findUnsent } from '@/forms/written.ts';
import { JournalPage } from '@/journal/JournalPage.tsx';
import { HeldContext } from '@/lib/held.ts';
import { openStorage } from '@/lib/storage.ts';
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
import { PersonContext } from '@/session/person-context.ts';
import { accessKey, type Person } from '@/session/person.ts';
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

import { ClosedPage } from './ClosedPage.tsx';
import { firstPageOf, type MainPage, mainPagesOf, openingOf, pageAt, type PageName, PAGES } from './pages.ts';
import { appTexts } from './texts.ts';
import { replaceAddress, useAddress } from './use-address.ts';

interface ShownPage {
  readonly name: string;
  readonly Page: ComponentType;
}

/** What each page is called and what it shows. Whom it is open to says `pages.ts`. */
const SHOWN: Readonly<Record<PageName, ShownPage>> = {
  morning: { name: appTexts.morning, Page: MorningPage },
  part_morning: { name: appTexts.morning, Page: PartMorningPage },
  venue_day: { name: appTexts.venueDay, Page: VenueDayPage },
  plan: { name: appTexts.plan, Page: PlanPage },
  shortages: { name: appTexts.shortages, Page: ShortagesPage },
  part_shortages: { name: appTexts.shortages, Page: PartShortagesPage },
  price_rises: { name: appTexts.priceRises, Page: PriceRisesPage },
  part_price_rises: { name: appTexts.priceRises, Page: PartPriceRisesPage },
  structure: { name: appTexts.structure, Page: StructurePage },
  structure_form: { name: appTexts.structure, Page: StructureFormPage },
  stock: { name: appTexts.stock, Page: StockPage },
  receipt: { name: appTexts.receipt, Page: ReceiptPage },
  opening: { name: appTexts.opening, Page: OpeningPage },
  cooking: { name: appTexts.cooking, Page: CookingPage },
  count: { name: appTexts.count, Page: CountPage },
  count_result: { name: appTexts.countResult, Page: CountResultPage },
  correction: { name: appTexts.correction, Page: CorrectionPage },
  purchases: { name: appTexts.purchases, Page: PurchasesPage },
  order: { name: appTexts.newOrder, Page: OrderPage },
  agreed_price: { name: appTexts.agreedPrice, Page: PricePage },
  recipes: { name: appTexts.recipes, Page: RecipesPage },
  new_recipe: { name: appTexts.newRecipe, Page: NewRecipePage },
  journal: { name: appTexts.journal, Page: JournalPage },
  shifts: { name: appTexts.shifts, Page: ShiftsPage },
  shift: { name: appTexts.shift, Page: ShiftPage },
  me: { name: appTexts.me, Page: MePage },
  employees: { name: appTexts.employees, Page: EmployeesPage },
  employee: { name: appTexts.employees, Page: EmployeePage },
  system: { name: appTexts.system, Page: SystemPage },
};

function titleOf(page: PageName, address: string): string {
  const part = partInAddress(address);
  return part ? (part.id === undefined ? newHeadings : correctionHeadings)[part.kind] : SHOWN[page].name;
}

/** Whoever opens RMS begins with the first page that is open to them. Returns whether they are still on the way there. */
function useFirstPage({ person, isSettled }: SessionState, address: string): boolean {
  const [arrivedId, setArrivedId] = useState<string>();
  // Without a role nobody has got anywhere yet.
  const hasRole = isSettled && person?.access != null;
  const isArriving = hasRole && arrivedId !== person.id && address !== INVITE_ADDRESS;
  // A press on «Утро» is another thing: it shows that this page is closed.
  const isLedOn = isArriving && address === MORNING_ADDRESS && openingOf(person, 'morning') !== 'open';
  const arrivedNow = !hasRole ? undefined : isArriving && !isLedOn ? person.id : arrivedId;
  if (arrivedNow !== arrivedId) setArrivedId(arrivedNow);
  const firstAddress = isLedOn ? firstPageOf(person).address : undefined;
  useEffect(() => {
    if (firstAddress !== undefined) replaceAddress(firstAddress);
  }, [firstAddress]);
  return isLedOn;
}

/**
 * Shows a page only to somebody who is signed in and whose role opens it. To everybody else it shows in its place why not, and
 * the page itself is not there and asks for nothing. The address stays as it is.
 */
export function App() {
  const state = useSession();
  const { person, isSettled, hasReplaced, ended, trouble } = state;
  const address = useAddress();
  const isLedOn = useFirstPage(state, address);
  // Whoever goes on to another page has read it.
  useEffect(() => session.forgetReplaced, [address]);

  if (address === INVITE_ADDRESS) {
    return (
      <Frame title={appTexts.invite}>
        <InvitePage person={isSettled ? person : undefined} />
      </Frame>
    );
  }
  const page = pageAt(address);
  const title = titleOf(page, address);
  const navigation = person?.access && <Navigation pages={mainPagesOf(person)} page={page} />;
  if (!isSettled || isLedOn || (person && person.access === undefined && !trouble)) {
    // Until the server has confirmed whom the page remembers, nothing of them is shown.
    return (
      <PersonContext value={person}>
        <Frame title={title} navigation={navigation}>
          <LoadingCard text={appTexts.loading} />
        </Frame>
      </PersonContext>
    );
  }
  if (!person) {
    return (
      <Frame title={appTexts.signIn}>
        <SignInPage ended={ended} trouble={trouble} />
      </Frame>
    );
  }
  if (person.access === undefined) {
    return (
      <Frame title={title}>
        <div aria-live="polite">{trouble && <ConnectionNotice state={trouble} />}</div>
      </Frame>
    );
  }
  const isOwnPage = person.access === null || page === 'me' || page === 'employees' || page === 'employee';
  return (
    <PersonContext value={person}>
      <Frame
        title={person.access === null ? appTexts.me : title}
        navigation={navigation}
        mark={<PersonMark person={person} isCurrent={isOwnPage} className="max-md:absolute max-md:top-1 max-md:right-0" />}
      >
        {hasReplaced && <ReplacedNotice key={`replaced by ${person.id}`} name={person.name} />}
        <PageOf person={person} page={page} address={address} />
      </Frame>
    </PersonContext>
  );
}

interface PageOfProps {
  readonly person: Person;
  readonly page: PageName;
  readonly address: string;
}

/** The last page that was open. */
interface OpenedPage {
  readonly address: string;
  readonly ownerId: string;
  /** Another person or another role is another page: nothing that was shown or opened may stay for it. */
  readonly key: string;
}

/**
 * The page, or why it is not open. If a role is taken from somebody while something that they have typed stands in a form, the
 * form stays in sight until they leave it: they have to be able to show it to somebody.
 */
function PageOf({ person, page, address }: PageOfProps) {
  const [opened, setOpened] = useState<OpenedPage>();
  const opening = openingOf(person, page);
  const key = accessKey(person);
  const isOpen = opening === 'open';
  const { draft } = PAGES[page];
  const isHeld =
    !isOpen && draft !== undefined && opened?.address === address && opened.ownerId === person.id && findUnsent(openStorage('sessionStorage'), person.id).includes(draft);
  const next = isOpen ? (opened?.address === address && opened.key === key ? opened : { address, key, ownerId: person.id }) : isHeld ? opened : undefined;
  if (next !== opened) setOpened(next);

  if (!isOpen && !isHeld) {
    if (!person.access) return <MePage key={key} />;
    const first = firstPageOf(person);
    return <ClosedPage reason={opening} first={{ name: SHOWN[first.name].name, address: first.address }} />;
  }
  const { Page } = SHOWN[page];
  const shown = <Page key={isHeld ? opened.key : key} />;
  if (draft === undefined) return shown;
  return (
    <HeldContext value={isHeld}>
      {/* Only to close everything in it at once: it is no group of fields, and it takes no place of its own. Its buttons would do nothing, and its links lead to what is closed as well. */}
      <fieldset role="presentation" disabled={isHeld} className={cn('contents', isHeld && '[&_a]:hidden [&_button]:hidden')}>
        {shown}
      </fieldset>
    </HeldContext>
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
      {/* On a phone the morning, the sign of the system and the mark of the person stand beside the name of the product, so the other names fit in. See `Navigation`. */}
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

/** So many names fit beside the name of the product on a phone. With more of them a second row begins. */
const MOST_IN_FIRST_ROW = 2;
/** So many fill that row, and then they stand from edge to edge. Fewer of them would only stand far apart. */
const FULL_ROW = 4;

interface NavigationProps {
  /** What is open to the person. */
  readonly pages: readonly MainPage[];
  /** The one that is open right now. */
  readonly page: PageName;
}

function Navigation({ pages, page }: NavigationProps) {
  const isOneRow = pages.length <= MOST_IN_FIRST_ROW;
  const inSecondRow = pages.filter(({ place }) => !STANDS_ABOVE[place]);
  if (pages.length === 0) return undefined;
  return (
    <nav
      aria-label={appTexts.navigation}
      className={cn('flex gap-0.5 md:gap-1', isOneRow ? 'max-md:absolute max-md:top-1 max-md:left-16' : inSecondRow.length >= FULL_ROW && 'max-md:justify-between')}
    >
      {pages.map(({ name, place }) => (
        <PageLink key={place} name={name} isCurrent={page === name} isInside={PAGES[page].belongsTo === place} className={isOneRow ? undefined : STANDS_ABOVE[place]}>
          {name === 'system' ? <SystemName /> : SHOWN[name].name}
        </PageLink>
      ))}
    </nav>
  );
}

/** On a phone with two rows these stand in the first one. */
const STANDS_ABOVE: Readonly<Partial<Record<MainPage['place'], string>>> = {
  morning: 'max-md:absolute max-md:top-1 max-md:left-16',
  system: 'max-md:absolute max-md:top-1 max-md:right-12',
};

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
  readonly name: PageName;
  readonly isCurrent: boolean;
  /** The open page belongs to it, for example a form to the page that leads there. */
  readonly isInside: boolean;
  readonly className: string | undefined;
  readonly children: ReactNode;
}

function PageLink({ name, isCurrent, isInside, className, children }: PageLinkProps) {
  return (
    <AppLink
      href={PAGES[name].address ?? MORNING_ADDRESS}
      aria-current={isCurrent ? 'page' : isInside || undefined}
      className={cn(
        'flex min-h-11 min-w-11 items-center justify-center rounded-full px-2.5 text-[15px] font-medium whitespace-nowrap transition-colors md:px-3 lg:px-4',
        isCurrent || isInside ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-card hover:text-foreground',
        className,
      )}
    >
      {children}
    </AppLink>
  );
}

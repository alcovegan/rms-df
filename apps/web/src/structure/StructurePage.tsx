import { Store } from 'lucide-react';
import type { ReactNode } from 'react';

import { newPartAddress, partAddress, type StructureKind } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { cn } from '@/lib/utils.ts';
import { NoGroup } from '@/stock/NoGroup.tsx';
import { usePeople } from '@/stock/use-people.ts';

import { nameOf, type Structure } from './ask-structure.ts';
import { KINDS } from './kinds.ts';
import { addNames, neededFirst, noVenuesText, structureTexts as texts } from './texts.ts';
import { useStructure } from './use-structure.ts';

/** What the group consists of, and the way to every form that changes it. */
export function StructurePage() {
  const { state, data: structure } = useStructure();
  const people = usePeople();
  const isDown = state === 'server-down' || state === 'database-down';
  return (
    <>
      <PageHeading explanation={texts.explanation}>{texts.heading}</PageHeading>
      <div aria-live="polite" className="empty:hidden">
        {isDown && <ConnectionNotice state={state}>{structure && texts.olderData}</ConnectionNotice>}
      </div>
      {!structure && !isDown && <LoadingCard text={texts.loading} />}
      {/* Whoever adds something has to be somebody. */}
      {structure && (people.data?.users.length === 0 ? <NoGroup /> : <Parts structure={structure} />)}
    </>
  );
}

function Parts({ structure }: { readonly structure: Structure }) {
  const { cities, venues, warehouses, legalEntities, brands } = structure;
  const shared = warehouses.filter(({ venueId }) => venueId === null);
  return (
    <>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <AddButton kind="venue" look={mainButton} />
        <AddButton kind="warehouse" />
        <AddButton kind="city" />
      </div>
      {venues.length === 0 && <NoVenues structure={structure} />}
      {cities.map((city) => (
        <City key={city.id} city={city} structure={structure} />
      ))}
      {shared.length > 0 && (
        <Section heading={texts.sharedWarehouses}>
          <Warehouses warehouses={shared} legalEntities={legalEntities} />
        </Section>
      )}
      <Section heading={texts.brands} action={<AddButton kind="brand" />}>
        <Brands brands={brands} />
      </Section>
      <Section heading={texts.legalEntities} action={<AddButton kind="legal-entity" />}>
        <ul>
          {legalEntities.map(({ id, name }) => (
            <Row key={id} kind="legal-entity" id={id} name={name} />
          ))}
        </ul>
      </Section>
    </>
  );
}

function AddButton({ kind, look = secondButton }: { readonly kind: StructureKind; readonly look?: string }) {
  return (
    <AppLink href={newPartAddress(kind)} className={look}>
      {addNames[kind]}
    </AppLink>
  );
}

/** What has to be there before the first venue. */
function NoVenues({ structure }: { readonly structure: Structure }) {
  const missing = (['city', 'brand', 'legal-entity'] as const).filter((kind) => structure[KINDS[kind].list].length === 0);
  return (
    <EmptyCard Icon={Store} heading={noVenuesText.heading}>
      {missing.length > 0 ? `${noVenuesText.first}: ${missing.map((kind) => neededFirst[kind]).join(', ')}.` : noVenuesText.ready}
    </EmptyCard>
  );
}

interface SectionProps {
  readonly heading: string;
  /** Beside the heading. */
  readonly beside?: ReactNode;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}

function Section({ heading, beside, action, children }: SectionProps) {
  return (
    <Card className="gap-2 p-4 shadow-card ring-0 sm:p-5">
      <div className="flex items-center justify-between gap-x-4">
        <h2 className="min-w-0 text-xl leading-snug font-medium tracking-tight wrap-anywhere">{heading}</h2>
        {beside}
      </div>
      {children}
      {action && <div className="mt-1 flex flex-col sm:flex-row">{action}</div>}
    </Card>
  );
}

function CorrectLink({ kind, id, name }: { readonly kind: StructureKind; readonly id: string; readonly name: string }) {
  return (
    <AppLink href={partAddress(kind, id)} aria-label={`${texts.correct}: ${name}`} className="flex min-h-11 shrink-0 items-center text-[15px] font-medium underline underline-offset-4">
      {texts.correct}
    </AppLink>
  );
}

interface RowProps {
  readonly kind: StructureKind;
  readonly id: string;
  readonly name: string;
  /** Smaller, below the name. */
  readonly children?: ReactNode;
  readonly className?: string;
}

function Row({ kind, id, name, children, className }: RowProps) {
  return (
    <li className={cn('flex items-start justify-between gap-x-4', className)}>
      <div className="min-w-0 py-2.5 text-base leading-snug wrap-anywhere">
        <p>{name}</p>
        {children}
      </div>
      <CorrectLink kind={kind} id={id} name={name} />
    </li>
  );
}

function City({ city, structure }: { readonly city: Structure['cities'][number]; readonly structure: Structure }) {
  const venues = structure.venues.filter(({ cityId }) => cityId === city.id);
  return (
    <Section heading={city.name} beside={<CorrectLink kind="city" id={city.id} name={city.name} />}>
      {venues.length === 0 && <p className="text-base text-muted-foreground">{texts.noVenues}</p>}
      <ul>
        {venues.map((venue) => (
          <Venue key={venue.id} venue={venue} structure={structure} />
        ))}
      </ul>
    </Section>
  );
}

/** On a wide screen its warehouses stand beside it. */
function Venue({ venue: { id, name, address, brandIds }, structure: { brands, warehouses, legalEntities } }: { readonly venue: Structure['venues'][number]; readonly structure: Structure }) {
  const brandNames = brandIds.map((brandId) => nameOf(brands, brandId)).filter((brand) => brand !== undefined);
  return (
    <li className="grid gap-x-10 border-t py-2 md:grid-cols-2">
      <div className="flex items-start justify-between gap-x-4">
        <div className="min-w-0 py-2.5 leading-snug wrap-anywhere">
          <h3 className="text-[17px] font-medium tracking-tight">{name}</h3>
          <p className="text-[15px] text-muted-foreground">{address}</p>
          {brandNames.length > 0 && (
            <p className="text-[15px] text-muted-foreground">
              {texts.brandsOf} {brandNames.join(', ')}
            </p>
          )}
        </div>
        <CorrectLink kind="venue" id={id} name={name} />
      </div>
      <Warehouses warehouses={warehouses.filter(({ venueId }) => venueId === id)} legalEntities={legalEntities} />
    </li>
  );
}

/** Whose they are only matters if there are several owners. */
function Warehouses({ warehouses, legalEntities }: Pick<Structure, 'warehouses' | 'legalEntities'>) {
  return (
    <ul aria-label={texts.warehouses}>
      {warehouses.map(({ id, name, legalEntityId }) => (
        <Row key={id} kind="warehouse" id={id} name={name}>
          {legalEntities.length > 1 && (
            <p className="text-[15px] text-muted-foreground">
              {texts.owner} {nameOf(legalEntities, legalEntityId)}
            </p>
          )}
        </Row>
      ))}
    </ul>
  );
}

/** The members of an umbrella brand stand below it. */
function Brands({ brands }: Pick<Structure, 'brands'>) {
  return (
    <ul>
      {brands
        .filter(({ umbrellaBrandId }) => umbrellaBrandId === null)
        .flatMap((brand) => [brand, ...brands.filter(({ umbrellaBrandId }) => umbrellaBrandId === brand.id)])
        .map(({ id, name, umbrellaBrandId }) => (
          <Row key={id} kind="brand" id={id} name={name} className={cn(umbrellaBrandId !== null && 'ml-3 border-l pl-4')} />
        ))}
    </ul>
  );
}

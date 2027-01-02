import { GIVEN_ROLES, ROLES } from '@rms/domain';
import { useId } from 'react';

import { ChoiceField, describeMistake, MistakeText, SwitchField } from '@/components/fields.tsx';
import { Card } from '@/components/ui/card.tsx';
import { fieldGrids } from '@/forms/field-grid.ts';
import { cn } from '@/lib/utils.ts';
import { CHECKBOX } from '@/reviews/checkbox-look.ts';
import type { Structure } from '@/structure/ask-structure.ts';
import { useStructure } from '@/structure/use-structure.ts';

import type { PersonRole } from './entered-person.ts';
import { describePurpose } from './role-words.ts';
import { personFormTexts as texts } from './texts.ts';

const WITHOUT = 'none';
const ROLE_CHOICES = [{ id: WITHOUT, name: texts.withoutRole }, ...GIVEN_ROLES.map((id) => ({ id, name: ROLES[id] }))];
const EVERYWHERE = 'group';
const PLACE_CHOICES = [
  { id: EVERYWHERE, name: texts.wholeGroup },
  { id: 'places', name: texts.choosePlaces },
];

interface RoleFieldsProps {
  /** Null: without a role. */
  readonly role: PersonRole | null;
  /** The role works nowhere, and it is time to say so. */
  readonly isNowhere: boolean;
  readonly onRole: (role: PersonRole | null) => void;
}

/** What a person may do, and where. */
export function RoleFields({ role, isNowhere, onRole }: RoleFieldsProps) {
  const chooseRole = (id: string): void => {
    const chosen = GIVEN_ROLES.find((one) => one === id);
    // Nowhere at first: everywhere would be too much to be given by not looking.
    onRole(chosen ? { wholeGroup: false, cityIds: [], venueIds: [], ...role, role: chosen } : null);
  };
  return (
    <Card className="gap-4 p-4 shadow-card ring-0 sm:p-5">
      <div className={cn('grid items-start gap-4', fieldGrids.three)}>
        <div className="flex min-w-0 flex-col gap-1.5">
          <ChoiceField label={texts.role} value={role?.role ?? WITHOUT} choices={ROLE_CHOICES} onValue={chooseRole} />
          <p aria-live="polite" className="px-1 text-sm text-pretty text-muted-foreground">
            {describePurpose(role?.role)}
          </p>
        </div>
        {role && (
          <SwitchField
            label={texts.where}
            value={role.wholeGroup ? EVERYWHERE : 'places'}
            choices={PLACE_CHOICES}
            onValue={(id) => onRole({ ...role, wholeGroup: id === EVERYWHERE })}
            className="max-md:flex-col max-md:items-stretch max-md:gap-1.5"
          />
        )}
      </div>
      {role && !role.wholeGroup && <Places role={role} isNowhere={isNowhere} onRole={onRole} />}
    </Card>
  );
}

interface PlacesProps extends Pick<RoleFieldsProps, 'isNowhere'> {
  readonly role: PersonRole;
  readonly onRole: (role: PersonRole) => void;
}

function Places({ role, isNowhere, onRole }: PlacesProps) {
  const id = useId();
  const { state, data } = useStructure();
  if (!data) {
    const isDown = state === 'server-down' || state === 'database-down';
    return (
      <p aria-live="polite" className="px-1 text-[15px] text-pretty text-muted-foreground">
        {isDown ? texts.noPlaces : texts.loadingPlaces}
      </p>
    );
  }
  // A city without venues may get some later, and the role would work there at once.
  return (
    <div className="flex flex-col gap-4 border-t pt-4">
      {isNowhere && (
        <MistakeText fieldId={id} className="text-base">
          {texts.nowhere}
        </MistakeText>
      )}
      <div className="grid items-start gap-x-4 gap-y-5 md:grid-cols-2 lg:grid-cols-3">
        {data.cities.map((city) => (
          <City key={city.id} mistakeOf={isNowhere ? id : undefined} city={city} venues={data.venues.filter(({ cityId }) => cityId === city.id)} role={role} onRole={onRole} />
        ))}
      </div>
    </div>
  );
}

interface CityProps extends Pick<PlacesProps, 'role' | 'onRole'> {
  readonly city: Structure['cities'][number];
  /** All of them that stand there now. */
  readonly venues: Structure['venues'];
  /** The role works nowhere: whose message says so. */
  readonly mistakeOf: string | undefined;
}

function City({ city, venues, mistakeOf, role, onRole }: CityProps) {
  const isWhole = role.cityIds.includes(city.id);
  const own = new Set(venues.map(({ id }) => id));
  const chooseCity = (isChosen: boolean): void =>
    onRole({
      ...role,
      cityIds: isChosen ? [...role.cityIds, city.id] : role.cityIds.filter((id) => id !== city.id),
      // The city brings all of them along, so they need not be named as well.
      venueIds: role.venueIds.filter((id) => !own.has(id)),
    });
  const chooseVenue = (venueId: string, isChosen: boolean): void => onRole({ ...role, venueIds: isChosen ? [...role.venueIds, venueId] : role.venueIds.filter((id) => id !== venueId) });
  return (
    <fieldset className="min-w-0">
      <legend className="px-1 pb-1 text-base font-medium tracking-tight wrap-anywhere">{city.name}</legend>
      <PlaceRow name={texts.wholeCity} hint={texts.alsoLater} isChosen={isWhole} mistakeOf={mistakeOf} onChoose={chooseCity} />
      {venues.map(({ id, name }) => (
        <PlaceRow key={id} name={name} isChosen={isWhole || role.venueIds.includes(id)} isIncluded={isWhole} onChoose={(isChosen) => chooseVenue(id, isChosen)} />
      ))}
    </fieldset>
  );
}

interface PlaceRowProps extends Partial<Pick<CityProps, 'mistakeOf'>> {
  readonly name: string;
  readonly hint?: string;
  readonly isChosen: boolean;
  /** Its city is chosen, so it cannot be left out. */
  readonly isIncluded?: boolean;
  readonly onChoose: (isChosen: boolean) => void;
}

/** The whole row takes the thumb. */
function PlaceRow({ name, hint, isChosen, isIncluded = false, mistakeOf, onChoose }: PlaceRowProps) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-1 py-1.5 text-base leading-snug hover:bg-muted has-disabled:cursor-default has-disabled:text-muted-foreground has-disabled:hover:bg-transparent">
      <input type="checkbox" checked={isChosen} disabled={isIncluded} onChange={({ target }) => onChoose(target.checked)} {...(mistakeOf !== undefined && describeMistake(mistakeOf, true))} className={CHECKBOX} />
      <span className="min-w-0 wrap-anywhere">
        {name}
        {hint !== undefined && <span className="block text-sm text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

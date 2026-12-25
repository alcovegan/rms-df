import { BookOpen } from 'lucide-react';

import { NEW_RECIPE_ADDRESS, RECEIPT_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { ChoiceField, NumberField } from '@/components/fields.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import type { Shortage } from '@/forms/send.ts';
import { userMistake } from '@/forms/texts.ts';
import { useChecking } from '@/forms/use-checking.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import { secondButton } from '@/lib/button-look.ts';
import type { QuestionView } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { findCurrentRecipe, type PreparationsReport } from '@/recipes/ask-preparations.ts';
import type { Choices } from '@/stock/ask-stock.ts';
import { findOtherWarehouse } from '@/stock/entered-document.ts';
import { ForeignDraft } from '@/stock/ForeignDraft.tsx';
import { formatQuantity } from '@/stock/format.ts';
import { describePeople } from '@/stock/people.ts';
import { unitNames } from '@/stock/units.ts';
import { useChosenWarehouse } from '@/stock/use-chosen-warehouse.ts';

import type { WarehouseReport } from './ask-warehouse.ts';
import type { CookingForm, CookingFormState } from './cooking-form.ts';
import { findCookingMistakes, findNeeds, hasCookingContent } from './entered-cooking.ts';
import { describeLack } from './lack.ts';
import { NeedsCard } from './NeedsCard.tsx';
import { isOutdated } from './outdated-recipe.ts';
import { cookingFate, cookingMistakes, cookingRefusals, cookingTexts as texts, madeMistakes } from './texts.ts';

interface CookingFieldsProps {
  readonly form: CookingForm;
  readonly formState: CookingFormState;
  readonly choices: Choices;
  readonly report: PreparationsReport;
  readonly recipesState: QuestionView<unknown>['state'];
  readonly stock: QuestionView<WarehouseReport>;
}

function isDown(state: QuestionView<unknown>['state']): state is 'server-down' | 'database-down' {
  return state === 'server-down' || state === 'database-down';
}

export function CookingFields({ form, formState: { entered, phase }, choices, report, recipesState, stock: { state: stockState, data: warehouse } }: CookingFieldsProps) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const { isLeft, leave } = useLeftFields<'quantity'>();
  const [chosenWarehouseId, rememberChoice] = useChosenWarehouse();

  const { preparations, today } = report;
  const preparation = preparations.find(({ id }) => id === entered.preparationId);
  const refusedRecipe = form.getRefusedRecipe();
  /** The server knows a newer recipe than the page. What is here must not be taken for the new one, nor sent again. */
  const isWaiting = refusedRecipe?.preparationId === entered.preparationId && isOutdated(report, refusedRecipe);
  const recipe = isWaiting ? undefined : findCurrentRecipe(report, entered.preparationId);
  // Until the answer about another warehouse comes, the items on hand are not the ones of the chosen warehouse.
  const stock = entered.warehouseId !== '' && warehouse?.warehouseId === entered.warehouseId ? warehouse.items : undefined;
  const needs = recipe ? findNeeds(recipe, entered.quantity, stock) : [];
  const mistakes = findCookingMistakes(entered, choices, recipe, needs);
  const foreignWarehouse = hasCookingContent(entered)
    ? findOtherWarehouse(entered.warehouseId, choices.warehouses, chosenWarehouseId)
    : undefined;
  // What is lacking is marked below at once, so here it is told only to somebody who wants to send it anyway.
  const isQuantityTold = isChecked || (mistakes.quantity !== 'lacking' && isLeft('quantity') && entered.quantity.trim() !== '');

  const lacking = needs.filter(({ isLacking }) => isLacking).length;
  // On a phone the list below is out of sight. Beside the button nobody overlooks it.
  const lackingWarning = lacking > 0 && phase.name === 'editing' ? `${texts.lackingCount} ${lacking}` : undefined;
  const mistakesWarning = isChecked && mistakes.count > 0 ? texts.mistakes : lackingWarning;

  const send = (): void => {
    if (isWaiting && phase.name !== 'unknown') return;
    if (phase.name !== 'unknown' && mistakes.count > 0) {
      showMistakes();
      return;
    }
    forget();
    void form.send({ recipeId: recipe?.id ?? '' });
  };
  const clear = (): void => {
    forget();
    form.clear();
  };
  const chooseWarehouse = (warehouseId: string): void => {
    rememberChoice(warehouseId);
    form.choose({ warehouseId });
  };

  return (
    <>
      <PhaseNotice phase={phase} fate={cookingFate} refusals={cookingRefusals} onClear={clear}>
        {phase.name === 'editing' && phase.shortages && <Shortages shortages={phase.shortages} />}
      </PhaseNotice>
      {foreignWarehouse && phase.name !== 'unknown' && <ForeignDraft warehouse={foreignWarehouse} />}
      <fieldset ref={fields} disabled={phase.name !== 'editing'} className="flex min-w-0 flex-col gap-3">
        <Card className="grid gap-4 p-4 shadow-card ring-0 sm:p-5 md:grid-cols-2">
          <ChoiceField
            label={texts.user}
            value={entered.userId}
            choices={describePeople(choices.users)}
            placeholder={texts.chooseUser}
            goneText={texts.goneFromList}
            mistake={isChecked && mistakes.isUserMissing ? userMistake : undefined}
            onValue={(userId) => form.choose({ userId })}
          />
          <ChoiceField
            label={texts.warehouse}
            value={entered.warehouseId}
            choices={choices.warehouses}
            placeholder={texts.chooseWarehouse}
            goneText={texts.goneFromList}
            mistake={isChecked && mistakes.isWarehouseMissing ? cookingMistakes.warehouse : undefined}
            onValue={chooseWarehouse}
          />
          <ChoiceField
            label={texts.preparation}
            value={entered.preparationId}
            choices={preparations}
            placeholder={texts.choosePreparation}
            goneText={texts.goneFromList}
            mistake={isChecked && mistakes.preparation ? cookingMistakes[mistakes.preparation] : undefined}
            onValue={(preparationId) => form.choose({ preparationId })}
          />
          <NumberField
            label={preparation ? `${texts.made}, ${unitNames[preparation.unit]}` : texts.made}
            value={entered.quantity}
            mistake={mistakes.quantity && isQuantityTold ? madeMistakes[mistakes.quantity] : undefined}
            onValue={(quantity) => form.choose({ quantity })}
            onLeave={leave('quantity')}
          />
        </Card>
      </fieldset>
      {isWaiting && phase.name !== 'unknown' && (
        <div aria-live="polite">
          {isDown(recipesState) ? <ConnectionNotice state={recipesState} /> : <LoadingCard text={texts.loadingRecipe} />}
        </div>
      )}
      {preparation && !recipe && !isWaiting && phase.name !== 'unknown' && (
        <InfoCard Icon={BookOpen}>
          <p>{texts.noRecipe}</p>
          <AppLink href={NEW_RECIPE_ADDRESS} className={cn(secondButton, 'mt-3 max-sm:px-4')}>
            {texts.openRecipes}
          </AppLink>
        </InfoCard>
      )}
      {preparation && recipe && phase.name !== 'unknown' && (
        <NeedsCard recipe={recipe} unit={preparation.unit} today={today} needs={needs} isStockOutdated={isDown(stockState)} />
      )}
      <ActionBar warning={isWaiting && phase.name === 'editing' ? texts.waitForRecipe : mistakesWarning}>
        <MainButton phase={phase} name={texts.send} onSend={send} onAnother={form.startAnother} />
      </ActionBar>
    </>
  );
}

/** What the server has missed. It knows more than the page: somebody may have taken it a moment ago. */
function Shortages({ shortages }: { readonly shortages: readonly Shortage[] }) {
  return (
    <>
      <ul className="mt-3 flex flex-col gap-2">
        {shortages.map((shortage) => (
          <ShortageLine key={shortage.stockItemId} shortage={shortage} />
        ))}
      </ul>
      <AppLink href={RECEIPT_ADDRESS} className={cn(secondButton, 'mt-4 mr-2')}>
        {texts.receive}
      </AppLink>
    </>
  );
}

function ShortageLine({ shortage }: { readonly shortage: Shortage }) {
  const { name, unit, needed, available } = shortage;
  const lack = describeLack(shortage);
  return (
    <li>
      <span className="font-medium wrap-anywhere">{name}</span>: {texts.needed.toLowerCase()} <span className="num">{formatQuantity(needed, unit)}</span>,{' '}
      {texts.available.toLowerCase()} <span className="num">{formatQuantity(available, unit)}</span>
      {/* That it is lacking stands in the heading already, unless both numbers look the same. */}
      {lack !== texts.lacking && `, ${lack}`}
    </li>
  );
}

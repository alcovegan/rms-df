import { Plus } from 'lucide-react';

import { ChoiceField, DayField, NumberField } from '@/components/fields.tsx';
import { RemoveButton } from '@/components/RemoveButton.tsx';
import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { quantityMistakes, userMistake } from '@/forms/texts.ts';
import { useChecking } from '@/forms/use-checking.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import { secondButton } from '@/lib/button-look.ts';
import { formatCalendarDay } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import type { Choices, StockItem } from '@/stock/ask-stock.ts';
import { describePeople } from '@/stock/people.ts';
import { unitNames } from '@/stock/units.ts';

import type { Dish } from './ask-dishes.ts';
import { findCurrentOf, type PreparationsReport } from './ask-preparations.ts';
import { chosenIdOf, type EnteredIngredient, findOrigin, findRecipeMistakes, type IngredientMistakes, MOST_INGREDIENTS } from './entered-recipe.ts';
import type { RecipeForm, RecipeFormState } from './recipe-form.ts';
import { recipeFate, recipeFormTexts as texts, recipeMistakes, recipeRefusals } from './texts.ts';

interface RecipeFieldsProps {
  readonly form: RecipeForm;
  readonly formState: RecipeFormState;
  readonly choices: Choices;
  readonly report: PreparationsReport;
  readonly dishes: readonly Dish[];
}

export function RecipeFields({ form, formState: { entered, phase }, choices, report, dishes }: RecipeFieldsProps) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const { isLeft, leave } = useLeftFields<'output'>();
  const { today, preparations } = report;
  const mistakes = findRecipeMistakes(entered, choices, dishes);
  const chosenId = chosenIdOf(entered);
  const preparation = preparations.find(({ id }) => id === chosenId);
  const dish = dishes.find(({ id }) => id === chosenId);
  const begunWith = (dish ?? preparation)?.recipes.find(({ id }) => id === entered.begunWith);
  const current = findCurrentOf([...dishes, ...preparations], chosenId, today);
  const origin = findOrigin(entered, report, dishes);
  const outputName = preparation ? `${texts.output}, ${unitNames[preparation.unit]}` : texts.output;
  /** A group without anything in it says nothing. */
  const makers = [
    { name: texts.dishes, choices: dishes },
    { name: texts.preparations, choices: preparations },
  ].filter((group) => group.choices.length > 0);
  const choose = (id: string): void => {
    const recipe = findCurrentOf([...dishes, ...preparations], id, today);
    if (dishes.some((one) => one.id === id)) form.chooseDish(id, recipe);
    else form.choosePreparation(id, recipe);
  };

  const send = (): void => {
    if (phase.name !== 'unknown' && mistakes.count > 0) {
      showMistakes();
      return;
    }
    forget();
    void form.send({ today });
  };
  const clear = (): void => {
    forget();
    form.clear();
  };

  return (
    <>
      <PhaseNotice phase={phase} fate={recipeFate} refusals={recipeRefusals} onClear={clear} />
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
            label={texts.preparation}
            value={chosenId}
            choices={makers}
            placeholder={texts.choosePreparation}
            goneText={texts.goneFromList}
            mistake={isChecked && mistakes.isPreparationMissing ? recipeMistakes.preparation : undefined}
            onValue={choose}
          />
          <DayField
            label={texts.validFrom}
            value={entered.validFrom ?? today}
            mistake={isChecked && mistakes.validFrom ? recipeMistakes[mistakes.validFrom] : undefined}
            onValue={(validFrom) => form.choose({ validFrom })}
          />
          <NumberField
            label={entered.dishId ? texts.portions : outputName}
            value={entered.output}
            mistake={mistakes.output && (isChecked || (isLeft('output') && entered.output.trim() !== '')) ? quantityMistakes[mistakes.output] : undefined}
            onValue={form.changeOutput}
            onLeave={leave('output')}
          />
        </Card>
        <Card className="gap-4 p-4 shadow-card ring-0 sm:p-5">
          <div className="flex flex-col gap-1.5">
            <h2 className="px-1 text-lg leading-snug font-medium tracking-tight">{texts.ingredients}</h2>
            {begunWith && phase.name === 'editing' && (
              <p className="px-1 text-[15px] text-pretty text-muted-foreground">
                {texts.begun} <span className="num">{formatCalendarDay(begunWith.validFrom, today)}</span>. {texts.begunAdvice}
              </p>
            )}
            {origin && phase.name === 'editing' && (
              <p className="px-1 text-[15px] text-pretty wrap-anywhere">
                {'unit' in origin ? texts.leftFrom : texts.leftFromDish} {origin.name}
              </p>
            )}
            {(current ? current.id !== entered.begunWith : origin) && phase.name === 'editing' && (
              <button type="button" onClick={() => form.startWith(current)} className={cn(secondButton, 'max-sm:px-3 max-sm:text-[15px] sm:self-start')}>
                {current ? texts.startWithCurrent : texts.startAnew}
              </button>
            )}
          </div>
          {entered.ingredients.map((ingredient, index) => (
            <IngredientRow
              key={ingredient.key}
              number={index + 1}
              ingredient={ingredient}
              stockItems={choices.stockItems}
              mistakes={mistakes.ingredients[index] ?? {}}
              isChecked={isChecked}
              onChange={(change) => form.changeIngredient(ingredient.key, change)}
              onRemove={entered.ingredients.length > 1 ? () => form.removeIngredient(ingredient.key) : undefined}
            />
          ))}
          {phase.name === 'editing' &&
            (entered.ingredients.length < MOST_INGREDIENTS ? (
              <button type="button" onClick={form.addIngredient} className={cn(secondButton, 'sm:self-start')}>
                <Plus aria-hidden className="size-5" />
                {texts.addIngredient}
              </button>
            ) : (
              <p className="px-1 text-[15px] text-muted-foreground">{texts.mostIngredients}</p>
            ))}
        </Card>
      </fieldset>
      <ActionBar warning={isChecked && mistakes.count > 0 ? texts.mistakes : undefined}>
        <MainButton phase={phase} name={texts.send} asAnother={texts.asAnother} onSend={send} onAnother={form.startAnother} />
      </ActionBar>
    </>
  );
}

interface IngredientRowProps {
  /** From one on. */
  readonly number: number;
  readonly ingredient: EnteredIngredient;
  readonly stockItems: readonly StockItem[];
  readonly mistakes: IngredientMistakes;
  readonly isChecked: boolean;
  readonly onChange: (change: Partial<Omit<EnteredIngredient, 'key'>>) => void;
  /** Undefined for the only one. */
  readonly onRemove: (() => void) | undefined;
}

function IngredientRow({ number, ingredient, stockItems, mistakes, isChecked, onChange, onRemove }: IngredientRowProps) {
  const { isLeft, leave } = useLeftFields<'quantity'>();
  const { stockItemId, quantity } = ingredient;
  const unit = stockItems.find(({ id }) => id === stockItemId)?.unit;
  const isQuantityTold = isChecked || (isLeft('quantity') && quantity.trim() !== '');
  const isItemTold = isChecked || mistakes.stockItemId !== 'missing';

  return (
    <fieldset
      aria-label={`${texts.ingredient} ${number}`}
      className="grid min-w-0 grid-cols-[minmax(0,1fr)_2.75rem] gap-x-2 gap-y-3 not-first-of-type:border-t not-first-of-type:pt-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_2.75rem] sm:gap-x-3 sm:not-first-of-type:border-t-0 sm:not-first-of-type:pt-0"
    >
      <div className="col-span-2 min-w-0 sm:col-span-1">
        <ChoiceField
          label={texts.ingredient}
          value={stockItemId}
          choices={stockItems}
          placeholder={texts.chooseIngredient}
          goneText={texts.goneFromList}
          mistake={mistakes.stockItemId && isItemTold ? recipeMistakes[mistakes.stockItemId] : undefined}
          onValue={(chosen) => onChange({ stockItemId: chosen })}
        />
      </div>
      <div className={cn('min-w-0', !onRemove && 'max-sm:col-span-2')}>
        <NumberField
          label={unit ? `${texts.taken}, ${unitNames[unit]}` : texts.taken}
          value={quantity}
          mistake={mistakes.quantity && isQuantityTold ? quantityMistakes[mistakes.quantity] : undefined}
          onValue={(entered) => onChange({ quantity: entered })}
          onLeave={leave('quantity')}
        />
      </div>
      {onRemove && (
        <div className="mt-6.5 flex h-13 items-center">
          <RemoveButton name={`${texts.removeIngredient} ${number}`} onRemove={onRemove} />
        </div>
      )}
    </fieldset>
  );
}

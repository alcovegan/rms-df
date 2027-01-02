import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';

import { NEW_RECIPE_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton } from '@/lib/button-look.ts';
import { formatCalendarDay, formatMoney, formatPortions } from '@/lib/format.ts';
import { useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { usePerson, useRights } from '@/session/person-context.ts';
import { formatQuantity } from '@/stock/format.ts';
import { TextWithCommand } from '@/system/TextWithCommand.tsx';
import { useOpening } from '@/use-opens.ts';
import { whoDoesForGroup } from '@/who-does-it.ts';

import { askDishes, type Dish, dishesMemory } from './ask-dishes.ts';
import { askPreparations, type Preparation, preparationsMemory, type Recipe, sortRecipes } from './ask-preparations.ts';
import { NoPreparations } from './NoPreparations.tsx';
import { noDishesText, recipesTexts } from './texts.ts';

const ask = () => askPreparations(fetch);
const askForDishes = () => askDishes(fetch);
/** Recipes change a few times a year, and all of them come every time. */
const USUAL_PAUSE_MS = 30_000;

export function RecipesPage() {
  const { may } = useRights();
  const [seesRecipes, seesMenu] = [may('recipes'), may('menu')];
  const preparations = useQuestion(preparationsMemory, seesRecipes ? ask : undefined, USUAL_PAUSE_MS);
  const menu = useQuestion(dishesMemory, seesMenu ? askForDishes : undefined, USUAL_PAUSE_MS);
  // Both answers come from the same server, so one trouble is told once.
  const state = [preparations.state, menu.state].find((one) => one === 'server-down' || one === 'database-down');
  // A part that is closed to the person is neither waited for nor missed.
  const isLoaded = (!seesRecipes || preparations.data !== undefined) && (!seesMenu || menu.data !== undefined);
  const isEmpty = isLoaded && !preparations.data?.preparations.length && !menu.data?.dishes.length;
  const isFilled = isLoaded && !isEmpty;

  return (
    <>
      <PageHeading explanation={isFilled && recipesTexts.explanation}>{recipesTexts.heading}</PageHeading>
      <div aria-live="polite" className="empty:hidden">
        {(state === 'server-down' || state === 'database-down') && <ConnectionNotice state={state}>{isFilled && recipesTexts.olderData}</ConnectionNotice>}
      </div>
      {!isLoaded && !state && <LoadingCard text={recipesTexts.loading} />}
      {isEmpty && !state && <NoPreparations />}
      {isFilled && (
        <>
          <AppLink href={NEW_RECIPE_ADDRESS} className={cn(mainButton, 'sm:self-start')}>
            <Plus aria-hidden className="size-5" />
            {recipesTexts.add}
          </AppLink>
          {menu.data && (
            <Section heading={recipesTexts.dishes}>
              {menu.data.dishes.length === 0 ? (
                <NoDishes />
              ) : (
                <ul className="flex flex-col gap-3">
                  {menu.data.dishes.map((dish) => (
                    <DishCard key={dish.id} dish={dish} today={menu.data?.today ?? ''} seesRecipes={seesRecipes} />
                  ))}
                </ul>
              )}
            </Section>
          )}
          {preparations.data && (
            <Section heading={recipesTexts.preparations}>
              {preparations.data.preparations.length === 0 ? (
                <NoPreparations />
              ) : (
                <ul className="flex flex-col gap-3">
                  {preparations.data.preparations.map((preparation) => (
                    <PreparationCard key={preparation.id} preparation={preparation} today={preparations.data?.today ?? ''} />
                  ))}
                </ul>
              )}
            </Section>
          )}
        </>
      )}
    </>
  );
}

function Section({ heading, children }: { readonly heading: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="px-2 pt-3 text-xl font-medium tracking-tight">{heading}</h2>
      {children}
    </section>
  );
}

/** A group from before the dishes. */
function NoDishes() {
  return (
    <Card className="gap-1.5 p-4 shadow-card ring-0 sm:p-5">
      <p className="text-lg leading-snug font-medium tracking-tight">{noDishesText.heading}</p>
      <p className="text-[15px] text-pretty text-muted-foreground">
        <TextWithCommand text={usePerson().isOwner ? noDishesText.explanation : noDishesText.forOthers} />
      </p>
    </Card>
  );
}

interface DishCardProps {
  readonly dish: Dish;
  readonly today: string;
  readonly seesRecipes: boolean;
}

function DishCard({ dish: { name, brandName, price, recipes }, today, seesRecipes }: DishCardProps) {
  return (
    <li>
      <Card className="gap-3 p-4 shadow-card ring-0 sm:p-5">
        <div className="flex items-baseline justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-lg leading-snug font-medium tracking-tight wrap-anywhere">{name}</h3>
            <p className="text-sm text-muted-foreground">{brandName}</p>
          </div>
          {price === null && <p className="shrink-0 text-[15px] text-muted-foreground">{recipesTexts.noPrice}</p>}
          {price != null && <p className="num shrink-0 text-lg font-medium">{formatMoney(price)}</p>}
        </div>
        {seesRecipes && <Recipes recipes={recipes} today={today} none={recipesTexts.noDishRecipe} formatOutput={formatPortions} />}
      </Card>
    </li>
  );
}

interface PreparationCardProps {
  readonly preparation: Preparation;
  readonly today: string;
}

function PreparationCard({ preparation: { name, unit, recipes }, today }: PreparationCardProps) {
  return (
    <li>
      <Card className="gap-3 p-4 shadow-card ring-0 sm:p-5">
        <h3 className="text-lg leading-snug font-medium tracking-tight wrap-anywhere">{name}</h3>
        <Recipes recipes={recipes} today={today} none={recipesTexts.none} formatOutput={(output) => formatQuantity(output, unit)} />
      </Card>
    </li>
  );
}

interface RecipesProps {
  readonly recipes: readonly Recipe[];
  readonly today: string;
  /** Said if none is in force. */
  readonly none: string;
  /** Kilograms of a preparation, portions of a dish. */
  readonly formatOutput: (output: Recipe['output']) => string;
}

/** The one in force. The others are behind a button. */
function Recipes({ recipes, today, none, formatOutput }: RecipesProps) {
  const { future, current, earlier } = sortRecipes(recipes, today);
  const others = future.length + earlier.length;
  const who = whoDoesForGroup('recipe', useOpening()(NEW_RECIPE_ADDRESS));
  return (
    <>
      {current ? (
        <RecipeContent recipe={current} formatOutput={formatOutput} today={today} since={recipesTexts.current} />
      ) : (
        <p className="text-[15px] text-pretty text-muted-foreground">{[none, who].filter(Boolean).join(' ')}</p>
      )}
      {others > 0 && (
        <details className="border-t">
          <summary className="-mb-2 flex min-h-11 cursor-pointer items-center text-[15px] font-medium underline underline-offset-4">
            {recipesTexts.others} {others}
          </summary>
          <ul className="flex flex-col gap-3 pt-3">
            {future.map((recipe) => (
              <OtherRecipe key={recipe.id} recipe={recipe} formatOutput={formatOutput} today={today} since={recipesTexts.future} />
            ))}
            {earlier.map((recipe) => (
              <OtherRecipe key={recipe.id} recipe={recipe} formatOutput={formatOutput} today={today} since={recipesTexts.earlier} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

interface RecipeContentProps extends Pick<RecipesProps, 'today' | 'formatOutput'> {
  readonly recipe: Recipe;
  /** The words before the day. */
  readonly since: string;
}

function OtherRecipe(props: RecipeContentProps) {
  return (
    <li className="rounded-2xl bg-muted p-4">
      <RecipeContent {...props} />
    </li>
  );
}

/** What comes out and what is taken: below each other on a phone, side by side on a wide screen. */
function RecipeContent({ recipe: { validFrom, output, ingredients, userName }, formatOutput, today, since }: RecipeContentProps) {
  return (
    <div className="grid gap-x-10 gap-y-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
      <div className="flex flex-col gap-0.5 text-[15px]">
        <p>
          {recipesTexts.output} <span className="num text-[17px] font-medium">{formatOutput(output)}</span>
        </p>
        <p className="text-muted-foreground">
          {since} <span className="num">{formatCalendarDay(validFrom, today)}</span>
        </p>
        <p className="text-muted-foreground wrap-anywhere">{userName}</p>
      </div>
      <ul aria-label={recipesTexts.taken} className="flex flex-col gap-2">
        {ingredients.map(({ stockItemId, name, unit, quantity }) => (
          <li key={stockItemId} className="flex items-baseline justify-between gap-4 text-[15px]">
            <span className="min-w-0 wrap-anywhere">{name}</span>
            <span className="num font-medium">{formatQuantity(quantity, unit)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

import { Plus } from 'lucide-react';

import { NEW_RECIPE_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton } from '@/lib/button-look.ts';
import { formatCalendarDay } from '@/lib/format.ts';
import { useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { formatQuantity } from '@/stock/format.ts';
import type { Unit } from '@/stock/units.ts';

import { askPreparations, type Preparation, preparationsMemory, type Recipe, sortRecipes } from './ask-preparations.ts';
import { NoPreparations } from './NoPreparations.tsx';
import { recipesTexts } from './texts.ts';

const ask = () => askPreparations(fetch);
/** Recipes change a few times a year, and all of them come every time. */
const USUAL_PAUSE_MS = 30_000;

export function RecipesPage() {
  const { state, data: report } = useQuestion(preparationsMemory, ask, USUAL_PAUSE_MS);
  const isDown = state === 'server-down' || state === 'database-down';
  const isFilled = report !== undefined && report.preparations.length > 0;

  return (
    <>
      <PageHeading explanation={isFilled && recipesTexts.explanation}>{recipesTexts.heading}</PageHeading>
      <div aria-live="polite" className="empty:hidden">
        {isDown && <ConnectionNotice state={state}>{isFilled && recipesTexts.olderData}</ConnectionNotice>}
      </div>
      {!report && !isDown && <LoadingCard text={recipesTexts.loading} />}
      {report && !isFilled && !isDown && <NoPreparations />}
      {isFilled && (
        <>
          <AppLink href={NEW_RECIPE_ADDRESS} className={cn(mainButton, 'sm:self-start')}>
            <Plus aria-hidden className="size-5" />
            {recipesTexts.add}
          </AppLink>
          <ul className="flex flex-col gap-3">
            {report.preparations.map((preparation) => (
              <PreparationCard key={preparation.id} preparation={preparation} today={report.today} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

interface PreparationCardProps {
  readonly preparation: Preparation;
  readonly today: string;
}

function PreparationCard({ preparation: { name, unit, recipes }, today }: PreparationCardProps) {
  const { future, current, earlier } = sortRecipes(recipes, today);
  const others = future.length + earlier.length;
  return (
    <li>
      <Card className="gap-3 p-4 shadow-card ring-0 sm:p-5">
        <h2 className="text-lg leading-snug font-medium tracking-tight wrap-anywhere">{name}</h2>
        {current ? (
          <RecipeContent recipe={current} unit={unit} today={today} since={recipesTexts.current} />
        ) : (
          <p className="text-[15px] text-muted-foreground">{recipesTexts.none}</p>
        )}
        {others > 0 && (
          <details className="border-t">
            <summary className="-mb-2 flex min-h-11 cursor-pointer items-center text-[15px] font-medium underline underline-offset-4">
              {recipesTexts.others} {others}
            </summary>
            <ul className="flex flex-col gap-3 pt-3">
              {future.map((recipe) => (
                <OtherRecipe key={recipe.id} recipe={recipe} unit={unit} today={today} since={recipesTexts.future} />
              ))}
              {earlier.map((recipe) => (
                <OtherRecipe key={recipe.id} recipe={recipe} unit={unit} today={today} since={recipesTexts.earlier} />
              ))}
            </ul>
          </details>
        )}
      </Card>
    </li>
  );
}

interface RecipeContentProps {
  readonly recipe: Recipe;
  /** Of the preparation. */
  readonly unit: Unit;
  readonly today: string;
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
function RecipeContent({ recipe: { validFrom, output, ingredients, userName }, unit, today, since }: RecipeContentProps) {
  return (
    <div className="grid gap-x-10 gap-y-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
      <div className="flex flex-col gap-0.5 text-[15px]">
        <p>
          {recipesTexts.output} <span className="num text-[17px] font-medium">{formatQuantity(output, unit)}</span>
        </p>
        <p className="text-muted-foreground">
          {since} <span className="num">{formatCalendarDay(validFrom, today)}</span>
        </p>
        <p className="text-muted-foreground wrap-anywhere">{userName}</p>
      </div>
      <ul aria-label={recipesTexts.taken} className="flex flex-col gap-2">
        {ingredients.map(({ stockItemId, name, unit: ownUnit, quantity }) => (
          <li key={stockItemId} className="flex items-baseline justify-between gap-4 text-[15px]">
            <span className="min-w-0 wrap-anywhere">{name}</span>
            <span className="num font-medium">{formatQuantity(quantity, ownUnit)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

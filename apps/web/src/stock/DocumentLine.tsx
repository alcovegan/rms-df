import { ChoiceField, NumberField } from '@/components/fields.tsx';
import { RemoveButton } from '@/components/RemoveButton.tsx';
import { Card } from '@/components/ui/card.tsx';
import { priceMistakes, quantityMistakes } from '@/forms/texts.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import { formatMoney } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';

import type { StockItem } from './ask-stock.ts';
import { costOfLine, type DocumentKind, type EnteredLine, type LineMistakes, toExactNumber } from './entered-document.ts';
import { choiceMistakes, formTexts } from './texts.ts';
import { unitNames } from './units.ts';

type NumberName = 'quantity' | 'price';

interface DocumentLineProps {
  readonly kind: DocumentKind;
  /** From one on. */
  readonly number: number;
  readonly line: EnteredLine;
  readonly stockItems: readonly StockItem[];
  readonly mistakes: LineMistakes;
  /** Somebody has tried to send the document: now empty fields are mistakes too. */
  readonly isChecked: boolean;
  readonly onChange: (change: Partial<Omit<EnteredLine, 'key'>>) => void;
  /** Undefined for the only line. */
  readonly onRemove: (() => void) | undefined;
}

export function DocumentLine({ kind, number, line, stockItems, mistakes, isChecked, onChange, onRemove }: DocumentLineProps) {
  const { isLeft, leave } = useLeftFields<NumberName>();
  const unit = stockItems.find(({ id }) => id === line.stockItemId)?.unit;
  const cost = costOfLine(kind, line);

  /** An empty field is a mistake only when the person wants to send. */
  const isTold = (name: NumberName) => isChecked || (isLeft(name) && line[name].trim() !== '');

  return (
    <fieldset aria-label={`${formTexts.line} ${number}`} className="min-w-0">
      {/* On a wide screen a line of the document is one line. */}
      <Card className="grid grid-cols-2 gap-3 p-4 shadow-card ring-0 sm:p-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_11rem]">
        <div className="col-span-2 min-w-0 md:col-span-1">
          <ChoiceField
            label={formTexts.item}
            value={line.stockItemId}
            choices={stockItems}
            placeholder={formTexts.chooseItem}
            goneText={formTexts.goneFromList}
            mistake={mistakes.stockItemId && (isChecked || mistakes.stockItemId === 'repeated') ? choiceMistakes[mistakes.stockItemId] : undefined}
            onValue={(stockItemId) => onChange({ stockItemId })}
          />
        </div>
        <NumberField
          label={unit ? `${formTexts.quantity}, ${unitNames[unit]}` : formTexts.quantity}
          value={line.quantity}
          mistake={mistakes.quantity && isTold('quantity') ? quantityMistakes[mistakes.quantity] : undefined}
          onValue={(quantity) => onChange({ quantity })}
          onLeave={leave('quantity')}
        />
        <NumberField
          label={unit ? `${formTexts.price}, ₽/${unitNames[unit]}` : formTexts.price}
          value={line.price}
          mistake={mistakes.price && isTold('price') ? priceMistakes[mistakes.price] : undefined}
          onValue={(price) => onChange({ price })}
          onLeave={leave('price')}
        />
        {/* Beside the fields and not beside their labels. */}
        <div
          className={cn(
            'col-span-2 -mb-1 flex min-h-11 items-center justify-between gap-2 pl-1 md:col-span-1 md:mt-6.5 md:mb-0 md:h-13 md:justify-end',
            !onRemove && 'max-md:hidden',
          )}
        >
          <p className="num min-w-0 text-base font-medium">{cost && formatMoney(toExactNumber(cost))}</p>
          {onRemove && <RemoveButton name={`${formTexts.removeLine} ${number}`} onRemove={onRemove} />}
        </div>
      </Card>
    </fieldset>
  );
}

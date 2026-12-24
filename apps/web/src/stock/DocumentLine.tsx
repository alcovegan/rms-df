import { Trash2 } from 'lucide-react';
import { useState } from 'react';

import { Card } from '@/components/ui/card.tsx';
import { formatMoney } from '@/lib/format.ts';

import type { StockItem } from './ask-stock.ts';
import { costOfLine, type DocumentKind, type EnteredLine, type LineMistakes, toExactNumber } from './entered-document.ts';
import { ChoiceField, NumberField } from './fields.tsx';
import { choiceMistakes, formTexts, priceMistakes, quantityMistakes } from './texts.ts';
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
  const [left, setLeft] = useState<ReadonlySet<NumberName>>(new Set());
  const unit = stockItems.find(({ id }) => id === line.stockItemId)?.unit;
  const cost = costOfLine(kind, line);

  /** A wrong number is named as soon as the person has left the field, an empty one only when they want to send. */
  const isTold = (name: NumberName) => isChecked || (left.has(name) && line[name].trim() !== '');
  const leave = (name: NumberName) => () => setLeft(new Set([...left, name]));

  return (
    <fieldset aria-label={`${formTexts.line} ${number}`} className="min-w-0">
      <Card className="gap-3 p-4 shadow-card ring-0 sm:p-5">
        <ChoiceField
          label={formTexts.item}
          value={line.stockItemId}
          choices={stockItems}
          placeholder={formTexts.chooseItem}
          goneText={formTexts.goneFromList}
          mistake={mistakes.stockItemId && (isChecked || mistakes.stockItemId === 'repeated') ? choiceMistakes[mistakes.stockItemId] : undefined}
          onValue={(stockItemId) => onChange({ stockItemId })}
        />
        <div className="grid grid-cols-2 gap-3">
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
        </div>
        {onRemove && (
          <div className="-mb-1 flex min-h-11 items-center justify-between gap-4 pl-1">
            <p className="num text-base font-medium">{cost && formatMoney(toExactNumber(cost))}</p>
            <button
              type="button"
              onClick={onRemove}
              aria-label={`${formTexts.removeLine} ${number}`}
              className="flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:invisible"
            >
              <Trash2 aria-hidden className="size-5" />
            </button>
          </div>
        )}
      </Card>
    </fieldset>
  );
}

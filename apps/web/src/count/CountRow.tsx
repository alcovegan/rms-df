import type { NumberProblem } from '@rms/domain';
import { type KeyboardEventHandler, useId } from 'react';

import { MistakeText, NumberInput } from '@/components/fields.tsx';
import { quantityMistakes } from '@/forms/texts.ts';
import { unitNames } from '@/stock/units.ts';

import type { SheetItem } from './ask-count.ts';

interface CountRowProps {
  readonly item: SheetItem;
  readonly quantity: string;
  readonly mistake: NumberProblem | undefined;
  readonly onQuantity: (text: string) => void;
  readonly onLeave: () => void;
  readonly onKeyDown: KeyboardEventHandler<HTMLInputElement>;
}

/** Every item looks the same, whatever the books say about it. The field is as wide as the longest quantity. */
export function CountRow({ item: { name, unit }, quantity, mistake, onQuantity, onLeave, onKeyDown }: CountRowProps) {
  const id = useId();
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_8.75rem_1.5rem] items-center gap-x-3 gap-y-1.5">
      <label htmlFor={id} className="px-1 text-base leading-snug font-medium wrap-anywhere hyphens-auto">
        {name}
      </label>
      <NumberInput id={id} isWrong={mistake !== undefined} value={quantity} onValue={onQuantity} onLeave={onLeave} onKeyDown={onKeyDown} enterKeyHint="next" />
      <span className="text-[15px] text-muted-foreground">{unitNames[unit]}</span>
      {mistake !== undefined && (
        <MistakeText fieldId={id} className="col-span-full justify-end">
          {quantityMistakes[mistake]}
        </MistakeText>
      )}
    </li>
  );
}

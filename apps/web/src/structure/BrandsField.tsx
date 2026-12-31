import { useId } from 'react';

import { describeMistake, MistakeText } from '@/components/fields.tsx';
import { CHECKBOX } from '@/reviews/checkbox-look.ts';

import type { Structure } from './ask-structure.ts';
import { fieldNames, structureFormTexts as texts } from './texts.ts';

interface BrandsFieldProps {
  readonly brands: Structure['brands'];
  readonly chosen: readonly string[];
  readonly mistake: string | undefined;
  readonly onChosen: (ids: string[]) => void;
}

/** Several of them may work in one venue. */
export function BrandsField({ brands, chosen, mistake, onChosen }: BrandsFieldProps) {
  const id = useId();
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1.5 px-1 text-sm text-muted-foreground">{fieldNames.brandIds}</legend>
      {brands.length === 0 && <p className="px-1 text-base">{texts.noBrands}</p>}
      <div className="grid gap-x-4 sm:grid-cols-2">
        {brands.map((brand) => (
          <label key={brand.id} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-2xl px-1 py-1.5 has-disabled:cursor-default sm:hover:bg-muted">
            <input
              type="checkbox"
              checked={chosen.includes(brand.id)}
              onChange={({ target }) => onChosen(target.checked ? [...chosen, brand.id] : chosen.filter((one) => one !== brand.id))}
              {...describeMistake(id, mistake !== undefined)}
              className={CHECKBOX}
            />
            <span className="min-w-0 text-[17px] leading-snug wrap-anywhere">{brand.name}</span>
          </label>
        ))}
      </div>
      {mistake !== undefined && <MistakeText fieldId={id}>{mistake}</MistakeText>}
    </fieldset>
  );
}

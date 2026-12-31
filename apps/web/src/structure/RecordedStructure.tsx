import type { ReactNode } from 'react';

import { newPartAddress, OPENING_ADDRESS, STRUCTURE_ADDRESS, type StructureKind } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { RecordedCard } from '@/forms/RecordedCard.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { rememberWarehouse } from '@/stock/remembered-warehouse.ts';

import { nameOf, type Structure } from './ask-structure.ts';
import type { StructureBody } from './entered-structure.ts';
import { addNames, describeAdded, recordedTexts as texts, structureFormTexts } from './texts.ts';

interface RecordedStructureProps {
  readonly kind: StructureKind;
  readonly body: StructureBody;
  readonly isCorrection: boolean;
  readonly structure: Structure | undefined;
}

/** What has been done, and what comes next. */
export function RecordedStructure({ kind, body, isCorrection, structure }: RecordedStructureProps) {
  const { name, cityId, address, warehouse } = body;
  if (isCorrection) return <RecordedCard heading={`${texts.corrected}: ${name}`} actions={<ToStructure look={mainButton} />} />;
  const warehouseId = kind === 'warehouse' ? body.id : warehouse?.id;
  return (
    <RecordedCard
      heading={describeAdded(kind, name)}
      actions={
        <>
          {warehouseId === undefined ? (
            <AppLink href={newPartAddress('venue')} className={mainButton}>
              {addNames.venue}
            </AppLink>
          ) : (
            <AppLink href={OPENING_ADDRESS} onClickCapture={() => rememberWarehouse(warehouseId)} className={mainButton}>
              {texts.opening}
            </AppLink>
          )}
          <ToStructure look={secondButton} />
        </>
      }
    >
      {warehouse && (
        <div className="flex flex-col gap-1 text-base text-pretty wrap-anywhere">
          <p>{[structure && nameOf(structure.cities, cityId), address].filter(Boolean).join(', ')}</p>
          <p>
            {texts.warehouse} «{warehouse.name}».
          </p>
          <p className="mt-2">{texts.noTill}</p>
        </div>
      )}
    </RecordedCard>
  );
}

function ToStructure({ look }: { readonly look: string }): ReactNode {
  return (
    <AppLink href={STRUCTURE_ADDRESS} className={look}>
      {structureFormTexts.toStructure}
    </AppLink>
  );
}

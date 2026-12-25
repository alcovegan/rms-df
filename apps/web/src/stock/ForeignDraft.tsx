import { FilePen } from 'lucide-react';

import { InfoCard } from '@/components/InfoCard.tsx';

import type { Warehouse } from './ask-stock.ts';
import { describeForeignDraft } from './texts.ts';

/** The form was begun for one warehouse, and then the person has chosen another one on the page of the stock. */
export function ForeignDraft({ warehouse }: { readonly warehouse: Warehouse }) {
  return <InfoCard Icon={FilePen}>{describeForeignDraft(warehouse.name)}</InfoCard>;
}

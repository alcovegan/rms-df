import { MORNING_ADDRESS, partPageInAddress } from '@/addresses.ts';
import { BackLink } from '@/components/BackLink.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { useRights } from '@/session/person-context.ts';
import { useAddress } from '@/use-address.ts';

import { InsteadOfPart } from './InsteadOfPart.tsx';
import { formatMorningDay, MorningContent, useMorning } from './MorningPage.tsx';
import { findPart, morningOfPart } from './parts.ts';
import { morningTexts, partTexts as texts } from './texts.ts';

/** The morning of a city or of a set of brands alone: the same screen, made of its venues. */
export function PartMorningPage() {
  const named = partPageInAddress(useAddress());
  const view = useMorning();
  const isWholeGroup = useRights().mayForAll('cost');
  // `App` opens this page only for such an address.
  if (!named) return undefined;
  const part = view.data && findPart(view.data, named);
  if (!view.data || !part) return <InsteadOfPart grouping={named.grouping} view={view} heading={morningTexts.heading} loading={morningTexts.loading} />;
  return (
    <>
      <div>
        <BackLink href={MORNING_ADDRESS}>{isWholeGroup ? texts.wholeGroup : texts.ownVenues}</BackLink>
        <PageHeading>{`${part.name}: ${texts.yesterday}, ${formatMorningDay(view.data.day)}`}</PageHeading>
      </div>
      {/* Another part is another page: nothing that was opened in this one may stay open. */}
      <MorningContent key={`${part.grouping}/${part.id}`} {...view} data={morningOfPart(view.data, part)} />
    </>
  );
}

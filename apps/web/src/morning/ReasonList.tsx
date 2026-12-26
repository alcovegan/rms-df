import { AppLink } from '@/components/AppLink.tsx';

import type { Reason } from './explain-costs.ts';

/** Why costs are not known and what to do about it, one below the other. */
export function ReasonList({ reasons }: { readonly reasons: readonly Reason[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {reasons.map(({ problem, text, advice, way }) => (
        <li key={problem} className="leading-snug">
          <p className="font-medium wrap-anywhere">{text}</p>
          {advice !== undefined && <p>{advice}</p>}
          {way && (
            <AppLink href={way.address} className="-mb-2 inline-flex min-h-11 items-center font-medium underline underline-offset-4">
              {way.name}
            </AppLink>
          )}
        </li>
      ))}
    </ul>
  );
}

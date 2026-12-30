import { CircleCheck, DatabaseZap, LoaderCircle, type LucideIcon, ServerOff } from 'lucide-react';

import { Card } from '@/components/ui/card.tsx';
import { formatFullMoment } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';

import type { SystemVersion } from './check-version.ts';
import { type PageState, pageTexts, textOf } from './texts.ts';
import { TextWithCommand } from './TextWithCommand.tsx';
import { useSystemStatus } from './use-system-status.ts';
import { useSystemVersion } from './use-system-version.ts';

interface StateLook {
  readonly Icon: LucideIcon;
  readonly card: string;
  readonly icon: string;
}

const BAD_LOOK = { card: 'bg-bad-soft text-foreground', icon: 'bg-bad text-bad-soft' };

const stateLooks: Record<PageState, StateLook> = {
  loading: { Icon: LoaderCircle, card: 'bg-card text-card-foreground', icon: 'bg-muted text-muted-foreground' },
  working: { Icon: CircleCheck, card: 'bg-hero text-hero-foreground', icon: 'bg-hero-foreground text-hero' },
  'database-down': { Icon: DatabaseZap, ...BAD_LOOK },
  'server-down': { Icon: ServerOff, ...BAD_LOOK },
};

/** As git shows it. */
const SHORT_NUMBER_LENGTH = 7;

const timeFormat = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });

export function SystemPage() {
  const status = useSystemStatus();
  const { version, hasVersion } = useSystemVersion();
  const state = status?.state ?? 'loading';
  const { heading, explanation } = textOf(state, hasVersion);
  const { Icon, card, icon } = stateLooks[state];

  return (
    <div className="flex flex-1 flex-col justify-center gap-4 pt-4 pb-4 sm:justify-start sm:pt-0">
      <Card
        className={cn(
          'gap-6 p-6 shadow-card ring-0 transition-colors sm:p-8 md:grid md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center md:gap-x-6 md:gap-y-0',
          card,
        )}
      >
        <span className={cn('flex size-12 items-center justify-center rounded-full', icon)}>
          <Icon aria-hidden className={cn('size-6', state === 'loading' && 'animate-spin')} />
        </span>
        <div aria-live="polite" className="flex flex-col gap-2">
          <h1 className="text-3xl leading-tight font-medium tracking-tight text-balance">{heading}</h1>
          <p className="text-base text-pretty">
            <TextWithCommand text={explanation} />
          </p>
        </div>
        {status?.state === 'working' && <DatabaseTime iso={status.databaseTime} />}
      </Card>
      <div className="flex flex-col gap-1 px-2 text-sm text-muted-foreground sm:flex-row sm:justify-between sm:gap-4">
        <p>{pageTexts.updatesItself}</p>
        {version && <VersionLine version={version} />}
      </div>
    </div>
  );
}

function VersionLine({ version: { number, time } }: { readonly version: SystemVersion }) {
  return <p title={number}>{pageTexts.version(number.slice(0, SHORT_NUMBER_LENGTH), formatFullMoment(time))}</p>;
}

function DatabaseTime({ iso }: { readonly iso: string }) {
  const moment = new Date(iso);
  return (
    <div className="flex flex-col gap-1 border-t border-current/15 pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-8">
      <p className="text-sm">{pageTexts.databaseTime}</p>
      <time dateTime={iso} className="num text-5xl leading-none font-medium tracking-tight">
        {timeFormat.format(moment)}
      </time>
      <p className="text-sm first-letter:uppercase">{dateFormat.format(moment)}</p>
    </div>
  );
}

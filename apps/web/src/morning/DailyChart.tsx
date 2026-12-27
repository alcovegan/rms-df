import { type PointerEvent, useEffect, useId, useMemo, useState } from 'react';

import { formatDay } from '@/shifts/format.ts';
import { cn } from '@/lib/utils.ts';

import type { ChartDay } from './ask-morning.ts';
import { type ChartKind, type ChartPoint, describeChart, toPoint } from './chart-days.ts';
import { centreOf, columnPath, createScale, dayAt, endOf, findStretches, placeName, type Plot } from './chart-geometry.ts';
import { chartTexts as texts } from './texts.ts';
import { useWidth } from './use-width.ts';

const DAYS_OF_WEEK = 7;
const TOP = 12;
/** For the names of the days. */
const FOOT = 26;
const LABEL_BASELINE = 6;
const WIDEST_COLUMN = 24;
const TOOLTIP_HALF = 112;
/** «план» in letters of 12 points, with a little to spare. */
const TARGET_NAME_WIDTH = 32;

const shortDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });

interface DailyChartProps {
  readonly kind: ChartKind;
  readonly days: readonly ChartDay[];
  readonly height: number;
  /** Of the last answer: a day of another year says its year. */
  readonly now: Date;
}

/** The days that a chart has something to draw for. Without any of them there is no chart. */
export function hasValues(kind: ChartKind, days: readonly ChartDay[]): boolean {
  return days.some((day) => toPoint(kind, day).value !== undefined);
}

/**
 * 28 days as columns or as a line. A pointer or a finger reads one of them, and so does an invisible slider of the browser:
 * the arrow keys work with it, and a screen reader says the day again whenever it changes.
 */
export function DailyChart({ kind, days, height, now }: DailyChartProps) {
  const [element, width] = useWidth<HTMLElement>();
  const [chosen, setChosen] = useState<number>();
  const summaryId = useId();
  const points = useMemo(() => days.map((day) => toPoint(kind, day)), [kind, days]);
  const isRead = chosen !== undefined;
  useEffect(() => {
    if (!isRead) return;
    // A finger leaves at once after a tap, and what it has asked for stays until it touches something else.
    const forget = ({ target }: Event): void => {
      if (target instanceof Node && !element.current?.contains(target)) setChosen(undefined);
    };
    document.addEventListener('pointerdown', forget);
    return () => document.removeEventListener('pointerdown', forget);
  }, [isRead, element]);

  const last = points.length - 1;
  const shown = Math.min(chosen ?? last, last);
  const current = points[shown];
  if (!current) return undefined;

  const look = (event: PointerEvent<HTMLElement>): void => {
    setChosen(dayAt(event.clientX - event.currentTarget.getBoundingClientRect().left, points.length, width));
  };
  const { name, summary } = describeChart(kind, points);
  const plot: Plot = { width, top: TOP, height: height - TOP - FOOT };
  const isIncomplete = points.some(({ note }) => note !== undefined);

  return (
    <div>
      {/* Above: the card beside this one has a chart too, and both of them have to stand on one line. */}
      {isIncomplete && kind === 'foodCost' && <p className="mb-3 text-[13px] leading-snug text-muted-foreground">{texts.hollowDots}</p>}
      <figure
        ref={element}
        aria-label={name}
        aria-describedby={summaryId}
        onPointerDown={look}
        onPointerMove={look}
        onPointerLeave={({ pointerType }) => pointerType === 'mouse' && setChosen(undefined)}
        className="relative min-w-0 touch-pan-y rounded-xl outline-offset-4 has-focus-visible:outline-2 has-focus-visible:outline-current"
        style={{ height }}
      >
        {width > 0 && (
          <svg width={width} height={height} aria-hidden className="absolute inset-0 block overflow-visible">
            <DayNames points={points} width={width} height={height} isBright={kind === 'overspend'} />
            {kind === 'foodCost' ? <Line days={days} points={points} plot={plot} chosen={chosen} /> : <Columns kind={kind} points={points} plot={plot} shown={shown} />}
          </svg>
        )}
        <input
          type="range"
          min={0}
          max={last}
          value={shown}
          onChange={({ target }) => setChosen(target.valueAsNumber)}
          onFocus={() => setChosen(shown)}
          onBlur={() => setChosen(undefined)}
          aria-label={name}
          aria-valuetext={tellDay(current, now)}
          className="pointer-events-none absolute inset-0 size-full opacity-0"
        />
        {isRead && <Reading point={current} now={now} x={centreOf(shown, points.length, width)} width={width} />}
      </figure>
      <p id={summaryId} hidden>
        {summary}
      </p>
      {isIncomplete && kind === 'overspend' && <p className="mt-2 text-[13px] leading-snug">{texts.hollowColumns}</p>}
    </div>
  );
}

function tellDay({ day, reading, note }: ChartPoint, now: Date): string {
  return [formatDay(day, now), reading, ...(note === undefined ? [] : [note])].join('. ');
}

interface ReadingProps {
  readonly point: ChartPoint;
  readonly now: Date;
  /** The middle of the day. */
  readonly x: number;
  readonly width: number;
}

/** What stands at the chosen day, above the chart. Near an edge it stays inside of the card. */
function Reading({ point: { day, reading, note }, now, x, width }: ReadingProps) {
  const half = Math.min(TOOLTIP_HALF, width / 2);
  return (
    <div
      className="pointer-events-none absolute bottom-full z-10 -mb-2 w-max -translate-x-1/2 rounded-2xl bg-foreground px-4 py-2.5 text-background shadow-xl"
      style={{ left: Math.min(Math.max(x, half), width - half), maxWidth: 2 * half }}
    >
      <p className="text-[17px] leading-snug font-medium tracking-tight">{reading}</p>
      <p className="text-[13px]">{formatDay(day, now)}</p>
      {note !== undefined && <p className="mt-0.5 text-[13px] leading-snug">{note}</p>}
    </div>
  );
}

interface DayNamesProps {
  readonly points: readonly ChartPoint[];
  readonly width: number;
  readonly height: number;
  readonly isBright: boolean;
}

/** Yesterday and the same weekday of the weeks before. */
function DayNames({ points, width, height, isBright }: DayNamesProps) {
  const last = points.length - 1;
  return points.map(({ day }, index) => {
    if ((last - index) % DAYS_OF_WEEK !== 0) return undefined;
    const isLast = index === last;
    return (
      <text
        key={day}
        x={isLast ? width : centreOf(index, points.length, width)}
        y={height - LABEL_BASELINE}
        textAnchor={isLast ? 'end' : 'middle'}
        className={cn('text-[12px]', isBright ? 'fill-hero-foreground' : isLast ? 'fill-foreground' : 'fill-muted-foreground', isLast && 'font-medium')}
      >
        {isLast ? texts.yesterday : shortDay.format(new Date(day)).replace('.', '')}
      </text>
    );
  });
}

interface ColumnsProps {
  readonly kind: 'overspend' | 'revenue';
  readonly points: readonly ChartPoint[];
  readonly plot: Plot;
  readonly shown: number;
}

function lookOfColumn(kind: ColumnsProps['kind'], point: ChartPoint, isShown: boolean, isSameWeekday: boolean): string {
  if (kind === 'revenue') return isShown ? 'fill-series' : isSameWeekday ? 'fill-series-mid' : 'fill-series-soft';
  const isSaving = (point.value ?? 0) < 0;
  // Only its outline: a part of the day is missing.
  if (point.note !== undefined) return cn('fill-transparent stroke-[1.5]', isSaving ? 'stroke-hero-saving' : isShown ? 'stroke-hero-foreground' : 'stroke-hero-foreground/60');
  return isSaving ? (isShown ? 'fill-hero-saving stroke-[1.5] stroke-hero-foreground' : 'fill-hero-saving') : isShown ? 'fill-hero-foreground' : 'fill-hero-column';
}

function Columns({ kind, points, plot, shown }: ColumnsProps) {
  const scale = createScale(points.flatMap(({ value }) => value ?? []), true, plot);
  const last = points.length - 1;
  const band = plot.width / points.length;
  const columnWidth = Math.min(WIDEST_COLUMN, band - Math.min(6, Math.max(2, band * 0.24)));
  const foot = scale(0);
  return points.map((point, index) => {
    const centre = centreOf(index, points.length, plot.width);
    if (point.value === undefined) return <NoValue key={point.day} x={centre} y={foot} className={kind === 'overspend' ? 'fill-hero-foreground' : 'fill-muted-foreground'} isShown={index === shown} />;
    return (
      <path
        key={point.day}
        d={columnPath(centre, columnWidth, foot, endOf(point.value, foot, scale))}
        className={cn('transition-colors duration-150', lookOfColumn(kind, point, index === shown, (last - index) % DAYS_OF_WEEK === 0))}
      />
    );
  });
}

/** A dot where a value would begin: the day is there, and nothing is known about it. */
function NoValue({ x, y, className, isShown }: { readonly x: number; readonly y: number; readonly className: string; readonly isShown: boolean }) {
  return <circle cx={x} cy={y - 2} r={isShown ? 3 : 1.75} className={className} />;
}

interface LineProps {
  readonly days: readonly ChartDay[];
  readonly points: readonly ChartPoint[];
  readonly plot: Plot;
  readonly chosen: number | undefined;
}

function Line({ days, points, plot, chosen }: LineProps) {
  const gradientId = useId();
  const targets = days.map(({ target }) => ({ value: target === null ? undefined : Number(target) }));
  const scale = createScale([...points, ...targets].flatMap(({ value }) => value ?? []), false, plot);
  const last = points.length - 1;
  const bottom = plot.top + plot.height;
  const at = (index: number): string => `${centreOf(index, points.length, plot.width)},${scale(points[index]?.value ?? 0)}`;
  const stretches = findStretches(points).map(({ days: places }) => places);
  const marked = chosen ?? last;
  const firstTarget = targets.findIndex(({ value }) => value !== undefined);
  const targetName = placeName((plot.width / targets.length) * firstTarget, scale(targets[firstTarget]?.value ?? 0), TARGET_NAME_WIDTH);

  return (
    <>
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--series)" stopOpacity="0.22" />
          <stop offset="1" stopColor="var(--series)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {stretches.map((places) => (
        <path
          key={places[0]}
          d={`M${places.map(at).join('L')}L${centreOf(places.at(-1) ?? 0, points.length, plot.width)},${bottom}L${centreOf(places[0] ?? 0, points.length, plot.width)},${bottom}Z`}
          fill={`url(#${gradientId})`}
        />
      ))}
      <TargetLine targets={targets} scale={scale} plot={plot} />
      {chosen !== undefined && <line x1={centreOf(chosen, points.length, plot.width)} x2={centreOf(chosen, points.length, plot.width)} y1={plot.top} y2={bottom} className="stroke-foreground/25" />}
      {stretches.flatMap((places) =>
        places.slice(1).map((index) => {
          // The food cost of such a day is lower than it really was, so the way to it is only drawn lightly.
          const isDoubtful = points[index]?.note !== undefined || points[index - 1]?.note !== undefined;
          return <path key={index} d={`M${at(index - 1)}L${at(index)}`} strokeWidth={isDoubtful ? 1.5 : 2.5} strokeDasharray={isDoubtful ? '2 4' : undefined} strokeLinecap="round" className="stroke-series" />;
        }),
      )}
      {points.map(({ day, value, note }, index) => {
        const isMarked = index === marked;
        const isAlone = value !== undefined && points[index - 1]?.value === undefined && points[index + 1]?.value === undefined;
        const x = centreOf(index, points.length, plot.width);
        if (value === undefined) return <NoValue key={day} x={x} y={bottom} className="fill-muted-foreground" isShown={index === chosen} />;
        if (note !== undefined) return <circle key={day} cx={x} cy={scale(value)} r={isMarked ? 6 : 4} strokeWidth={2} className="fill-card stroke-series" />;
        if (!isMarked && !isAlone) return undefined;
        return <circle key={day} cx={x} cy={scale(value)} r={isMarked ? 6 : 3} strokeWidth={isMarked ? 2.5 : 0} className="fill-series stroke-card" />;
      })}
      {/* Above the line, with a rim in the colour of the card: they often cross. */}
      {firstTarget >= 0 && (
        <text x={targetName.x} y={targetName.y} textAnchor={targetName.anchor} className="fill-muted-foreground stroke-card stroke-4 text-[12px] [paint-order:stroke]">
          {texts.target}
        </text>
      )}
    </>
  );
}

interface TargetLineProps {
  readonly targets: readonly { readonly value: number | undefined }[];
  readonly scale: (value: number) => number;
  readonly plot: Plot;
}

/** Every day has its own target, so the line has a step where somebody has set another one. */
function TargetLine({ targets, scale, plot }: TargetLineProps) {
  const band = plot.width / targets.length;
  const path = findStretches(targets)
    .map(({ days }) => {
      const steps = days.map((index) => `${scale(targets[index]?.value ?? 0)}H${band * (index + 1)}`);
      return `M${band * (days[0] ?? 0)},${steps.join('V')}`;
    })
    .join('');
  return <path d={path} fill="none" strokeWidth={1.5} strokeDasharray="6 4" className="stroke-muted-foreground" />;
}

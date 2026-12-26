import { ChevronDown, CircleAlert } from 'lucide-react';
import { type ComponentProps, type ReactNode, type Ref, useId } from 'react';

import { createPressWatch } from '@/lib/after-press.ts';
import { cn } from '@/lib/utils.ts';

const afterPress = createPressWatch(window);

/** At least 16 points of text: a smaller field makes an iPhone zoom in. A closed field looks like plain text. */
const FIELD =
  'h-13 w-full min-w-0 rounded-2xl border bg-background px-4 text-[17px] text-foreground outline-offset-0 disabled:border-transparent disabled:bg-transparent disabled:px-1 disabled:opacity-100';

interface FieldProps {
  readonly label: string;
  readonly mistake?: string | undefined;
}

interface FieldFrameProps extends FieldProps {
  readonly id: string;
  readonly children: ReactNode;
}

function mistakeId(id: string): string {
  return `${id}-mistake`;
}

function FieldFrame({ id, label, mistake, children }: FieldFrameProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="px-1 text-sm text-muted-foreground">
        {label}
      </label>
      {children}
      {mistake !== undefined && <MistakeText fieldId={id}>{mistake}</MistakeText>}
    </div>
  );
}

function describeMistake(id: string, isWrong: boolean) {
  return isWrong ? { 'aria-invalid': true, 'aria-describedby': mistakeId(id) } : {};
}

interface NumberInputProps extends Pick<ComponentProps<'input'>, 'enterKeyHint' | 'onKeyDown'> {
  readonly id: string;
  readonly isWrong: boolean;
  readonly value: string;
  readonly onValue: (value: string) => void;
  /** Never in the middle of a click: a message that appears now must not push the clicked button away. */
  readonly onLeave: () => void;
}

/** The field alone, for a page that has another place for its name and its mistake. */
export function NumberInput({ id, isWrong, value, onValue, onLeave, ...props }: NumberInputProps) {
  return (
    <input
      {...props}
      id={id}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={value}
      onChange={(event) => onValue(event.target.value)}
      onBlur={() => afterPress(onLeave)}
      {...describeMistake(id, isWrong)}
      className={cn(FIELD, 'num', isWrong && 'border-bad')}
    />
  );
}

export function MistakeText({ fieldId, className, children }: { readonly fieldId: string; readonly className?: string; readonly children: string }) {
  return (
    <p id={mistakeId(fieldId)} className={cn('flex gap-1.5 px-1 text-sm leading-snug text-bad', className)}>
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

type NumberFieldProps = FieldProps & Pick<NumberInputProps, 'value' | 'onValue' | 'onLeave'>;

/** Keeps exactly what was typed: a mistake is named and not corrected in silence. */
export function NumberField({ label, mistake, ...input }: NumberFieldProps) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} mistake={mistake}>
      <NumberInput id={id} isWrong={mistake !== undefined} {...input} />
    </FieldFrame>
  );
}

interface DayFieldProps extends FieldProps {
  /** `YYYY-MM-DD`, or empty while the day is not complete. */
  readonly value: string;
  readonly onValue: (day: string) => void;
  /** What an empty field means, or another short advice. */
  readonly hint?: string;
  /** Tells whether only a part of the day is filled in: the value is empty then, as if nobody had touched the field. */
  readonly onLeave?: (isIncomplete: boolean) => void;
  /** For a form that has to know it before `onLeave` tells: a press on its button comes first. */
  readonly ref?: Ref<HTMLInputElement>;
}

/** The calendar of the phone itself. */
export function DayField({ label, mistake, value, onValue, hint, onLeave, ref }: DayFieldProps) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} mistake={mistake}>
      <input
        ref={ref}
        id={id}
        type="date"
        value={value}
        onChange={(event) => onValue(event.target.value)}
        onBlur={({ target }) => {
          const { badInput } = target.validity;
          if (onLeave) afterPress(() => onLeave(badInput));
        }}
        {...describeMistake(id, mistake !== undefined)}
        className={cn(FIELD, 'num appearance-none', mistake !== undefined && 'border-bad')}
      />
      {hint !== undefined && <p className="px-1 text-sm text-pretty text-muted-foreground">{hint}</p>}
    </FieldFrame>
  );
}

export interface Choice {
  readonly id: string;
  readonly name: string;
}

/** Choices of one kind under a name of their own. */
export interface ChoiceGroup {
  readonly name: string;
  readonly choices: readonly Choice[];
}

interface ChoiceFieldProps extends FieldProps, Pick<ComponentProps<'select'>, 'className'> {
  /** An empty text if nothing is chosen. */
  readonly value: string;
  readonly choices: readonly (Choice | ChoiceGroup)[];
  /** Shown while nothing is chosen. */
  readonly placeholder?: string;
  /** Shown if the chosen one is not in the list any more. */
  readonly goneText?: string;
  readonly onValue: (id: string) => void;
}

function renderChoice({ id, name }: Choice) {
  return (
    <option key={id} value={id}>
      {name}
    </option>
  );
}

/** The list of the phone itself: large, scrolls with a thumb and works for a screen reader. */
export function ChoiceField({ label, mistake, value, choices, placeholder, goneText, onValue, className }: ChoiceFieldProps) {
  const id = useId();
  const isGone = value !== '' && !choices.flatMap((choice) => ('choices' in choice ? choice.choices : choice)).some((choice) => choice.id === value);
  return (
    <FieldFrame id={id} label={label} mistake={mistake}>
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(event) => onValue(event.target.value)}
          {...describeMistake(id, mistake !== undefined)}
          className={cn(FIELD, 'peer appearance-none truncate pr-11', mistake !== undefined && 'border-bad', className)}
        >
          {value === '' && <option value="">{placeholder}</option>}
          {isGone && <option value={value}>{goneText}</option>}
          {choices.map((choice) =>
            'choices' in choice ? (
              <optgroup key={choice.name} label={choice.name}>
                {choice.choices.map(renderChoice)}
              </optgroup>
            ) : (
              renderChoice(choice)
            ),
          )}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute peer-disabled:hidden top-1/2 right-4 size-5 -translate-y-1/2 text-muted-foreground" />
      </div>
    </FieldFrame>
  );
}

import { ChevronDown, CircleAlert, Eye, EyeOff } from 'lucide-react';
import { type ComponentProps, type ReactNode, type Ref, useId, useState } from 'react';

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

export function describeMistake(id: string, isWrong: boolean) {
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

/** For a mistake that has no room below its field. `fieldId` says which one is meant. */
export function MistakeText({ fieldId, className, children }: { readonly fieldId: string; readonly className?: string; readonly children: string }) {
  return (
    <p id={mistakeId(fieldId)} className={cn('flex gap-1.5 px-1 text-sm leading-snug text-bad', className)}>
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

interface TextFieldProps extends FieldProps {
  readonly value: string;
  readonly onValue: (value: string) => void;
  readonly onLeave: () => void;
}

/** A name or an address. */
export function TextField({ label, mistake, value, onValue, onLeave }: TextFieldProps) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} mistake={mistake}>
      <input
        id={id}
        type="text"
        autoComplete="off"
        value={value}
        onChange={(event) => onValue(event.target.value)}
        onBlur={() => afterPress(onLeave)}
        {...describeMistake(id, mistake !== undefined)}
        className={cn(FIELD, mistake !== undefined && 'border-bad')}
      />
    </FieldFrame>
  );
}

interface PhoneFieldProps extends FieldProps, Pick<ComponentProps<'input'>, 'autoComplete' | 'name'> {
  readonly value: string;
  readonly onValue: (value: string) => void;
  readonly onLeave?: () => void;
}

/** A phone number in any spelling. */
export function PhoneField({ label, mistake, value, onValue, onLeave, autoComplete = 'off', name }: PhoneFieldProps) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} mistake={mistake}>
      <input
        id={id}
        type="tel"
        name={name}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onValue(event.target.value)}
        onBlur={() => onLeave && afterPress(onLeave)}
        {...describeMistake(id, mistake !== undefined)}
        className={cn(FIELD, 'num', mistake !== undefined && 'border-bad')}
      />
    </FieldFrame>
  );
}

interface PasswordFieldProps extends FieldProps {
  /** Tells the password manager of the phone whether it has one or has to make one. */
  readonly autoComplete: 'current-password' | 'new-password';
  readonly value: string;
  readonly onValue: (value: string) => void;
  readonly hint?: string;
  /** What the button says for a screen reader. */
  readonly show: string;
  readonly hide: string;
}

/** Hidden at first. On a phone it is easy to mistype, so it can be looked at. */
export function PasswordField({ label, mistake, autoComplete, value, onValue, hint, show, hide }: PasswordFieldProps) {
  const id = useId();
  const [isShown, setShown] = useState(false);
  const Icon = isShown ? EyeOff : Eye;
  return (
    <FieldFrame id={id} label={label} mistake={mistake}>
      <div className="relative">
        <input
          id={id}
          type={isShown ? 'text' : 'password'}
          name="password"
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(event) => onValue(event.target.value)}
          {...describeMistake(id, mistake !== undefined)}
          className={cn(FIELD, 'pr-13', mistake !== undefined && 'border-bad')}
        />
        <button
          type="button"
          aria-label={isShown ? hide : show}
          onClick={() => setShown(!isShown)}
          className="absolute top-1/2 right-1 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
        >
          <Icon aria-hidden className="size-5" />
        </button>
      </div>
      {hint !== undefined && mistake === undefined && <p className="px-1 text-sm text-pretty text-muted-foreground">{hint}</p>}
    </FieldFrame>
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
  readonly hint?: string | undefined;
  /** Tells whether only a part of the day is filled in: the value is empty then, as if nobody had touched the field. */
  readonly onLeave?: (isIncomplete: boolean) => void;
  /** For a form that has to know it before `onLeave` tells: a press on its button comes first. */
  readonly ref?: Ref<HTMLInputElement>;
}

/** The calendar of the phone itself. */
export function DayField(props: DayFieldProps) {
  const id = useId();
  return <CalendarField id={id} type="date" {...props} />;
}

interface MomentFieldProps extends DayFieldProps {
  readonly id: string;
  /** Its mistake stands somewhere else, in a `MistakeText`. */
  readonly isWrong: boolean;
}

/** A day and a time, `YYYY-MM-DDTHH:MM` by the clock of the reader. */
export function MomentField(props: MomentFieldProps) {
  // Without a last day a browser takes years of six digits.
  return <CalendarField type="datetime-local" max="9999-12-31T23:59" {...props} />;
}

interface CalendarFieldProps extends DayFieldProps, Pick<MomentFieldProps, 'id'>, Partial<Pick<MomentFieldProps, 'isWrong'>>, Pick<ComponentProps<'input'>, 'max'> {
  readonly type: 'date' | 'datetime-local';
}

function CalendarField({ id, type, max, label, mistake, isWrong = mistake !== undefined, value, onValue, hint, onLeave, ref }: CalendarFieldProps) {
  return (
    <FieldFrame id={id} label={label} mistake={mistake}>
      <input
        ref={ref}
        id={id}
        type={type}
        max={max}
        value={value}
        onChange={(event) => onValue(event.target.value)}
        onBlur={({ target }) => {
          const { badInput } = target.validity;
          if (onLeave) afterPress(() => onLeave(badInput));
        }}
        {...describeMistake(id, isWrong)}
        className={cn(FIELD, 'num appearance-none', isWrong && 'border-bad')}
      />
      {hint !== undefined && <p className="px-1 text-sm text-pretty text-muted-foreground">{hint}</p>}
    </FieldFrame>
  );
}

export interface Choice {
  readonly id: string;
  readonly name: string;
}

interface SwitchFieldProps {
  readonly label: string;
  /** One of the choices. */
  readonly value: string;
  /** Two or three short names. */
  readonly choices: readonly Choice[];
  readonly onValue: (id: string) => void;
  readonly className?: string;
}

/** All choices side by side, one of them is always chosen. On a phone it is one row together with its name. */
export function SwitchField({ label, value, choices, onValue, className }: SwitchFieldProps) {
  const id = useId();
  return (
    <div role="radiogroup" aria-labelledby={id} className={cn('flex min-w-0 items-center justify-between gap-2 md:flex-col md:items-stretch md:justify-start md:gap-1.5', className)}>
      <p id={id} className="pl-1 text-sm text-muted-foreground">
        {label}
      </p>
      <div className="flex h-13 shrink-0 rounded-2xl border bg-background p-[3px] has-disabled:border-transparent has-disabled:bg-transparent">
        {choices.map((choice) => (
          <label
            key={choice.id}
            className="relative flex min-w-11 grow basis-0 cursor-pointer items-center justify-center rounded-[13px] px-3 text-base font-medium text-muted-foreground transition-colors has-checked:bg-foreground has-checked:text-background has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:cursor-default"
          >
            <input type="radio" name={id} value={choice.id} checked={choice.id === value} onChange={() => onValue(choice.id)} className="sr-only" />
            {choice.name}
          </label>
        ))}
      </div>
    </div>
  );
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

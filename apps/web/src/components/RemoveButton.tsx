import { Trash2 } from 'lucide-react';

interface RemoveButtonProps {
  readonly name: string;
  readonly onRemove: () => void;
}

export function RemoveButton({ name, onRemove }: RemoveButtonProps) {
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={name}
      className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:invisible"
    >
      <Trash2 aria-hidden className="size-5" />
    </button>
  );
}

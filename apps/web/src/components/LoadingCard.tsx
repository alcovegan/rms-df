import { Card } from '@/components/ui/card.tsx';
import { Skeleton } from '@/components/ui/skeleton.tsx';

const ROWS = 4;

export function LoadingCard({ text }: { readonly text: string }) {
  return (
    <Card className="gap-5 p-5 shadow-card ring-0 sm:p-6">
      <p className="text-base text-muted-foreground">{text}</p>
      {Array.from({ length: ROWS }, (_, row) => (
        <div key={row} aria-hidden className="flex items-center justify-between gap-6">
          <Skeleton className="h-5 w-2/5 rounded-full bg-border" />
          <Skeleton className="h-5 w-1/4 rounded-full bg-border" />
        </div>
      ))}
    </Card>
  );
}

import type { ReactNode } from 'react';

interface PageHeadingProps {
  readonly children: ReactNode;
  readonly explanation?: ReactNode;
}

export function PageHeading({ children, explanation }: PageHeadingProps) {
  return (
    <div className="flex flex-col gap-1.5 px-2 pt-2 pb-1">
      <h1 className="text-3xl font-medium tracking-tight">{children}</h1>
      {explanation && <p className="max-w-prose text-[15px] text-pretty text-muted-foreground">{explanation}</p>}
    </div>
  );
}

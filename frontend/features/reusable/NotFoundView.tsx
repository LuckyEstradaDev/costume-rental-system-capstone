import Link from "next/link";
import {Compass, SearchX} from "lucide-react";

import {Button} from "@/components/ui/button";
import {Card} from "@/components/ui/card";
import {cn} from "@/lib/utils";

type NotFoundViewProps = {
  open?: boolean;
  code?: string;
  title?: string;
  description?: string;
  actions?: React.ReactNode;
  showBrowseAction?: boolean;
  className?: string;
};

export function NotFoundView({
  open = false,
  code = "404",
  title = "Page not found",
  description = "The page you are looking for does not exist or may have been moved.",
  actions,
  showBrowseAction = true,
  className,
}: NotFoundViewProps) {
  const Surface = open ? "section" : Card;

  return (
    <Surface
      className={cn(
        "flex w-full flex-col items-center justify-center gap-5 py-14 text-center",
        !open && "border border-border/60 bg-background px-6 shadow-sm",
        className,
      )}
    >
      <div className="relative flex size-20 items-center justify-center rounded-full bg-muted">
        <span className="absolute inset-0 animate-ping rounded-full bg-muted motion-reduce:animate-none" />
        <SearchX className="relative size-9 text-primary" aria-hidden />
      </div>

      <div className="max-w-lg space-y-2">
        {code && (
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-primary">
            {code}
          </p>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {title}
        </h1>
        <p className="text-base leading-6 text-muted-foreground">{description}</p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3">
        {actions ?? (
          <>
            <Button asChild>
              <Link href="/">
                <Compass className="size-4" />
                Back to home
              </Link>
            </Button>
            {showBrowseAction ? (
              <Button asChild variant="outline">
                <Link href="/dashboard/browse">Browse collection</Link>
              </Button>
            ) : null}
          </>
        )}
      </div>
    </Surface>
  );
}

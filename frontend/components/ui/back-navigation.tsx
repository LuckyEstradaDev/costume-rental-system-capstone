import type {ComponentProps} from "react";
import Link from "next/link";
import {ChevronLeft} from "lucide-react";
import {cn} from "@/lib/utils";

const backClassName = "inline-flex min-h-9 w-fit cursor-pointer items-center gap-1 rounded-sm text-base text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50";

function BackChevron() {
  return <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-primary" />;
}

export function BackLink({children, className, ...props}: ComponentProps<typeof Link>) {
  return (
    <Link className={cn(backClassName, className)} {...props}>
      <BackChevron />
      {children}
    </Link>
  );
}

export function BackButton({children, className, ...props}: ComponentProps<"button">) {
  return (
    <button type="button" className={cn(backClassName, className)} {...props}>
      <BackChevron />
      {children}
    </button>
  );
}

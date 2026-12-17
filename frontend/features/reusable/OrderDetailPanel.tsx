import type {ReactNode} from "react";
import type {LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";

export function OrderDetailPanel({
  title,
  children,
  open = false,
  wide = false,
  singleColumn = false,
  className,
  action,
  customContent = false,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
  wide?: boolean;
  singleColumn?: boolean;
  className?: string;
  action?: ReactNode;
  customContent?: boolean;
}) {
  return (
    <section className={cn("min-w-0", !open && "rounded-lg border border-border/50 bg-background p-5 md:p-6", className)}>
      <div className={cn("flex flex-wrap items-center justify-between gap-3", open ? "mb-4" : "mb-5")}>
        <h2 className="text-xl font-semibold text-primary md:text-2xl">{title}</h2>
        {action}
      </div>
      {customContent ? children : <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-4", !singleColumn && "sm:grid-cols-2", !singleColumn && wide && "lg:grid-cols-4")}>
        {children}
      </dl>}
    </section>
  );
}

export function OrderDetailField({
  label,
  value,
  icon: Icon,
  className,
}: {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 items-start justify-between gap-4", className)}>
      <dt className="flex min-w-0 max-w-[45%] items-start gap-2.5 break-words text-sm text-muted-foreground">
        {Icon && <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />}
        <span>{label}</span>
      </dt>
      <dd className="min-w-0 flex-1 break-words text-right text-base font-medium leading-relaxed text-primary">
        {value}
      </dd>
    </div>
  );
}

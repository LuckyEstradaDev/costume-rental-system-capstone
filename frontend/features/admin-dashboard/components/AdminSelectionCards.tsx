"use client";

import {useId, type ComponentType} from "react";
import {cn} from "@/lib/utils";

export type AdminSelectionOption<T extends string = string> = {
  value: T;
  label: string;
  icon?: ComponentType<{className?: string}>;
};

export function AdminSelectionCards<T extends string>({label, options, value, onChange, required}: {
  label: string;
  options: readonly AdminSelectionOption<T>[];
  value: T | "";
  onChange: (value: T) => void;
  required?: boolean;
}) {
  const name = useId();

  return <fieldset className="min-w-0">
    <legend className="mb-2 text-sm font-medium">{label}</legend>
    <div className={cn("grid grid-cols-2 gap-2", options[0]?.icon && "gap-3",
      options[0]?.icon && options.length === 3 && "sm:grid-cols-3")}>
      {options.map(({value: choice, label: title, icon: Icon}) => <label key={choice} className="relative min-w-0">
        <input className="peer sr-only" type="radio" name={name} value={choice} required={required}
          checked={value === choice} onChange={() => onChange(choice)} />
        <span className={cn(
          "flex cursor-pointer items-center justify-center border bg-background text-center leading-snug text-foreground transition-colors hover:border-primary/60 hover:bg-muted peer-checked:border-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring/60 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
          Icon
            ? "h-full min-h-32 flex-col gap-3 rounded-xl border-border/70 p-3 text-xs font-semibold peer-checked:bg-primary peer-checked:text-primary-foreground peer-checked:hover:bg-primary-hover sm:p-5 sm:text-sm"
            : "min-h-12 rounded-lg border-border px-2 py-2 text-sm peer-checked:bg-primary peer-checked:text-primary-foreground peer-checked:hover:bg-primary-hover",
        )}>
          {Icon && <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center bg-transparent sm:size-16">
            <Icon className="size-6 sm:size-8" />
          </span>}
          {title}
        </span>
      </label>)}
    </div>
  </fieldset>;
}

import type {ComponentType} from "react";
import {cn} from "@/lib/utils";

export type AdminChoiceOption<T extends string> = {
  value: T;
  label: string;
  icon: ComponentType<{className?: string}>;
};

export function AdminChoiceCards<T extends string>({options, disabled, onSelect, bareIcons = false}: {
  options: readonly AdminChoiceOption<T>[];
  disabled?: boolean;
  bareIcons?: boolean;
  onSelect: (value: T) => void;
}) {
  return (
    <div className={cn("grid min-w-0 gap-3", options.length === 1 ? "mx-auto w-full max-w-48" : "grid-cols-2")}>
      {options.map(({value, label, icon: Icon}) => (
        <button key={value} type="button" disabled={disabled} onClick={() => onSelect(value)}
          className="group flex aspect-square min-h-32 min-w-0 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-border/70 bg-background p-3 text-center transition-colors hover:border-primary/60 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 sm:p-5">
          <span aria-hidden="true" className={cn("grid size-12 shrink-0 place-items-center text-primary sm:size-16", !bareIcons && "rounded-2xl bg-muted")}>
            <Icon className="size-6 sm:size-8" />
          </span>
          <span className="text-xs font-semibold text-foreground sm:text-sm">{label}</span>
        </button>
      ))}
    </div>
  );
}

"use client";

import {useId} from "react";

export type BrowsePriceMode = "rent" | "purchase";

export function BrowsePriceModeSlider({
  value,
  onChange,
  label,
}: {
  value: BrowsePriceMode;
  onChange: (mode: BrowsePriceMode) => void;
  label: string;
}) {
  const name = useId();

  return (
    <fieldset className="pointer-events-auto relative grid w-fit grid-cols-2 rounded-full border border-primary/25 bg-background p-1 text-primary">
      <legend className="sr-only">{label}</legend>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-primary transition-transform duration-300 ease-out motion-reduce:transition-none ${value === "purchase" ? "translate-x-full" : ""}`}
      />
      {(["rent", "purchase"] as const).map((mode) => (
        <label key={mode} className="relative cursor-pointer">
          <input type="radio" name={name} value={mode} checked={value === mode} onChange={() => onChange(mode)} className="peer sr-only" />
          <span className="block rounded-full px-3 py-2 text-center text-sm font-bold transition-colors peer-checked:text-primary-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary motion-reduce:transition-none">
            {mode === "rent" ? "Rental" : "Purchase"}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

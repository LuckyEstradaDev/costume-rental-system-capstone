"use client";

import {useState} from "react";
import {Minus, Plus} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";

export function QuantityStepper({id, value, onChange, max = Number.MAX_SAFE_INTEGER, disabled = false}: {
  id?: string;
  value: number;
  onChange: (value: number) => void;
  max?: number;
  disabled?: boolean;
}) {
  const [isBlank, setIsBlank] = useState(false);
  const unavailable = disabled || max < 1;
  const update = (next: number) => {
    setIsBlank(false);
    onChange(Math.max(1, Math.min(next, max)));
  };

  return (
    <div className="inline-flex w-fit items-center rounded-md border border-input p-1">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Decrease quantity"
        disabled={unavailable || value <= 1}
        onClick={() => update(value - 1)}
      >
        <Minus aria-hidden />
      </Button>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        aria-label="Quantity"
        value={isBlank || max < 1 ? "" : value}
        disabled={unavailable}
        onBlur={() => setIsBlank(false)}
        onChange={(event) => {
          const input = event.target.value;
          if (input === "") setIsBlank(true);
          else if (/^[0-9]+$/.test(input)) update(Number(input));
        }}
        className="h-7 w-10 border-0 px-0.5 text-center font-semibold tabular-nums"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Increase quantity"
        disabled={unavailable || value >= max}
        onClick={() => update(value + 1)}
      >
        <Plus aria-hidden />
      </Button>
    </div>
  );
}

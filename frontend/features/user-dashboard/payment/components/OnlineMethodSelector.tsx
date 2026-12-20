"use client";

import {Fragment, useId} from "react";
import Image from "next/image";
import {METHOD_LOGOS} from "./PaymentMethodDisplay";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {cn} from "@/lib/utils";
import {
  METHOD_LABELS,
  ONLINE_PAYMENT_METHODS,
  type OnlinePaymentMethod,
} from "../types/IPaymongo";

const LOGO_HEIGHTS: Record<OnlinePaymentMethod, string> = {
  card: "h-12",
  gcash: "h-14",
  paymaya: "h-7",
  qrph: "h-7",
};

type OnlineMethodSelectorProps = {
  method: OnlinePaymentMethod;
  onMethodChange: (method: OnlinePaymentMethod) => void;
  ariaLabel?: string;
};

export function OnlineMethodSelector({
  method,
  onMethodChange,
  ariaLabel = "Online payment method",
}: OnlineMethodSelectorProps) {
  const groupName = useId();

  return (
    <TooltipProvider>
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
      >
        {ONLINE_PAYMENT_METHODS.map((value) => {
          const logo = METHOD_LOGOS[value];
          const isDisabled = value !== "qrph";
          const isActive = method === value && !isDisabled;

          const option = (
            <label
              tabIndex={isDisabled ? 0 : undefined}
              className={cn(
                "relative flex h-20 items-center justify-center rounded-lg border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/50",
                isDisabled
                  ? "cursor-not-allowed border-border bg-background opacity-50 grayscale focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  : isActive
                    ? "cursor-pointer border-primary bg-background"
                    : "cursor-pointer border-border bg-background hover:bg-muted/40",
              )}
            >
              <input
                type="radio"
                name={groupName}
                value={value}
                checked={isActive}
                disabled={isDisabled}
                onChange={() => onMethodChange(value)}
                aria-label={METHOD_LABELS[value]}
                className="sr-only"
              />
              <Image
                src={logo}
                alt=""
                width={logo.width}
                height={logo.height}
                unoptimized
                className={cn(
                  "w-auto max-w-full object-contain",
                  LOGO_HEIGHTS[value],
                )}
              />
            </label>
          );

          if (!isDisabled) {
            return <Fragment key={value}>{option}</Fragment>;
          }

          return (
            <Tooltip key={value}>
              <TooltipTrigger asChild>{option}</TooltipTrigger>
              <TooltipContent side="top">{value === "card" ? "Soon to be implemented" : "Currently unavailable"}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </TooltipProvider>
  );
}

"use client";

import {useId} from "react";
import {CalendarClock, Info} from "lucide-react";
import {Checkbox} from "@/components/ui/checkbox";
import {Tooltip, TooltipContent, TooltipProvider, TooltipTrigger} from "@/components/ui/tooltip";
import {PaymentTypeSelector} from "./PaymentTypeSelector";
import type {ReservationPaymentMethod} from "../types/checkout";
import {cn} from "@/lib/utils";

type ReserveOutfitSelectorProps = {
  reserveOutfit: boolean;
  onReserveOutfitChange: (checked: boolean) => void;
  reservationPaymentMethod: ReservationPaymentMethod;
  onReservationPaymentMethodChange: (method: ReservationPaymentMethod) => void;
  disabledReason?: string;
};

export function ReserveOutfitSelector({
  reserveOutfit,
  onReserveOutfitChange,
  reservationPaymentMethod,
  onReservationPaymentMethodChange,
  disabledReason,
}: ReserveOutfitSelectorProps) {
  const reservationId = useId();
  const headingId = useId();
  const paymentPanelId = useId();
  const disabledReasonId = useId();

  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className={cn(
        "rounded-lg border border-border transition-colors",
        reserveOutfit ? "bg-background" : "bg-background hover:bg-muted/40",
      )}
    >
      <h3 id={headingId} className="px-4 pt-4 text-base font-semibold text-primary">
        Reservation payment
      </h3>
      <div className="flex items-center gap-3 p-4">
        <Checkbox
          id={reservationId}
          aria-controls={paymentPanelId}
          aria-describedby={disabledReason ? disabledReasonId : undefined}
          disabled={Boolean(disabledReason)}
          checked={reserveOutfit}
          onCheckedChange={(checked) => onReserveOutfitChange(checked === true)}
        />
        <label
          htmlFor={reservationId}
          className={cn("flex min-w-0 flex-1 items-center gap-3", disabledReason ? "cursor-not-allowed" : "cursor-pointer")}
        >
          <CalendarClock
            className={cn(
              "size-5 shrink-0",
              reserveOutfit ? "text-primary" : "text-muted-foreground",
            )}
          />
          <span className="min-w-0">
            <span className="block text-base font-semibold text-foreground leading-relaxed">
              Reserve outfit (50%)
            </span>
            <span className="mt-0.5 block text-base text-muted-foreground leading-relaxed">
              Pay the 50% reservation fee online or in cash, then pay the remaining balance.
            </span>
          </span>
        </label>
        {disabledReason && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" aria-label="Why is reservation payment unavailable?"
                  aria-describedby={disabledReasonId}
                  className="shrink-0 rounded-sm p-2 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                  <Info className="size-5" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent sideOffset={4}>{disabledReason}</TooltipContent>
            </Tooltip>
            <span id={disabledReasonId} className="sr-only">{disabledReason}</span>
          </TooltipProvider>
        )}
      </div>

      <div
        id={paymentPanelId}
        inert={!reserveOutfit}
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-in-out motion-reduce:transition-none",
          reserveOutfit ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <PaymentTypeSelector
            isBalancePayment={false}
            isReservationPayment
            className="rounded-lg border-x-0 border-b-0"
            paymentType={reservationPaymentMethod === "cash" ? "cash" : "online"}
            onPaymentTypeChange={(type) =>
              onReservationPaymentMethodChange(
                type === "cash" ? "cash" : reservationPaymentMethod === "cash" ? "qrph" : reservationPaymentMethod,
              )
            }
            onlinePaymentMethod={reservationPaymentMethod === "cash" ? "qrph" : reservationPaymentMethod}
            onOnlinePaymentMethodChange={onReservationPaymentMethodChange}
          />
        </div>
      </div>
    </div>
  );
}

"use client";

import {useState} from "react";
import {CalendarDays, Info} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Calendar} from "@/components/ui/calendar";
import {Label} from "@/components/ui/label";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {formatReadableDate} from "@/lib/formatters";
import {getReturnDate} from "@/lib/rental";
import {cn} from "@/lib/utils";
import {AddressFields} from "@/features/address/components/AddressFields";
import type {AddressFormValue} from "@/features/address/types";
import type {
  CheckoutFormState,
  UpdateCheckoutField,
} from "@/features/user-dashboard/cart/types/checkout";

type RentCheckoutFieldsProps = {
  formState: CheckoutFormState;
  updateField: UpdateCheckoutField;
  address: AddressFormValue;
  onAddressChange: (value: AddressFormValue) => void;
};

export function RentCheckoutFields({
  formState,
  updateField,
  address,
  onAddressChange,
}: RentCheckoutFieldsProps) {
  const [open, setOpen] = useState(false);

  const selectedDate = formState.eventDate
    ? new Date(formState.eventDate)
    : undefined;
  const returnDate = selectedDate ? getReturnDate(selectedDate) : undefined;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return (
    <div className="space-y-[calc(var(--spacing)*8+2px)] md:space-y-[calc(var(--spacing)*10+2px)]">
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="eventDate">Event date</Label>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                id="eventDate"
                type="button"
                variant="field"
                className={cn(
                  "h-10 w-full justify-start gap-2 font-normal",
                  !selectedDate && "text-muted-foreground",
                )}
              >
                <CalendarDays className="size-4" />
                {selectedDate
                  ? formatReadableDate(selectedDate)
                  : "Select your event date"}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-auto p-0">
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={(date) => {
                  updateField("eventDate", date ? date.toISOString() : "");
                  setOpen(false);
                }}
                disabled={{before: today}}
              />
            </PopoverContent>
          </Popover>
        </div>

        <div className="space-y-4 rounded-lg bg-primary p-4 text-white">
          <div className="flex items-center gap-3">
            <CalendarDays className="size-6 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h3 className="text-base font-semibold leading-relaxed">
                Return by
              </h3>
              <p className="mt-1 text-base leading-relaxed" aria-live="polite">
                {returnDate
                  ? <strong className="font-semibold">{formatReadableDate(returnDate)}</strong>
                  : "Select an event date to see your return date."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Info className="size-6 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h3 className="text-base font-semibold leading-relaxed">
                Allow time for alterations
              </h3>
              <p className="text-base leading-relaxed">
                We recommend picking up your outfit{" "}
                <strong className="font-semibold">
                  at least 2 weeks before your event date
                </strong>{" "}
                to allow time for alterations.
              </p>
            </div>
          </div>
        </div>
      </div>



      <div className="space-y-4">
        <div>
          <p className="text-xl font-semibold text-primary md:text-2xl">
            Address
          </p>
          <p className="mt-1 text-base leading-relaxed text-muted-foreground">
            Region, city or municipality, and barangay are required. We save
            this to your profile for next time.
          </p>
        </div>

        <AddressFields
          value={address}
          onChange={onAddressChange}
          idPrefix="rent-checkout-address"
        />
      </div>
    </div>
  );
}

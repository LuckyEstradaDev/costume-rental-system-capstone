import {Banknote, CalendarClock, CirclePercent} from "lucide-react";
import {reservationCancellationPolicy} from "../cancellation-policy";
import {CheckoutInstructions} from "./CheckoutInstructions";

const reservationCancellationInstruction = {
  icon: Banknote,
  title: reservationCancellationPolicy.title,
  description: (
    <>
      You may cancel a reservation, but the <strong className="font-semibold text-foreground">{reservationCancellationPolicy.lead.toLowerCase()} {reservationCancellationPolicy.rule}</strong>.
    </>
  ),
};

export function CancellationPolicy({reservationOnly = false}: {reservationOnly?: boolean}) {
  return (
    <CheckoutInstructions
      title="Reservation and cancellation policy"
      instructions={reservationOnly ? [reservationCancellationInstruction] : [
        {
          icon: CalendarClock,
          title: "Pay within 24 hours",
          description: <>Cash and online reservations must be paid <strong className="font-semibold text-foreground">within 24 hours of placing your order</strong>. Unpaid reservations will be automatically cancelled.</>,
        },
        reservationCancellationInstruction,
        {
          icon: CirclePercent,
          title: "Fully paid orders",
          description: <><strong className="font-semibold text-foreground">Fully paid outfits cannot be cancelled for a change of mind.</strong> After a fully paid purchase is cancelled, you may request an exchange for a different in-stock outfit from the same category. Pay any price increase at handover. Lower-priced replacements have no refund.</>,
        },
      ]}
    />
  );
}

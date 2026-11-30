import {Banknote, CalendarClock, CirclePercent} from "lucide-react";
import {reservationCancellationPolicy} from "../cancellation-policy";
import {CheckoutInstructions} from "./CheckoutInstructions";

const reservationCancellationInstruction = {
  icon: Banknote,
  title: reservationCancellationPolicy.title,
  description: (
    <>
      {reservationCancellationPolicy.lead}{" "}
      <strong className="font-semibold text-foreground">{reservationCancellationPolicy.rule}</strong>.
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
          description: <><strong className="font-semibold text-foreground">Fully paid outfits are non-refundable for a change of mind.</strong> Once your purchase is fully paid, you may request an exchange before pickup, after pickup, or after cancellation. Choose a different in-stock outfit from the same category at any price. At handover, you pay the difference for a higher-priced outfit or receive the difference back in person for a lower-priced outfit. Staff confirm availability at the exchange.</>,
        },
      ]}
    />
  );
}

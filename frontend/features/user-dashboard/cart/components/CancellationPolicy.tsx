import {reservationCancellationPolicy} from "../cancellation-policy";
import {CheckoutInstructions} from "./CheckoutInstructions";

const reservationCancellationInstruction = {
  title: reservationCancellationPolicy.title,
  description: (
    <>
      You can cancel a reservation. <strong>{reservationCancellationPolicy.lead} {reservationCancellationPolicy.rule}.</strong>
    </>
  ),
};

export function CancellationPolicy({reservationOnly = false}: {reservationOnly?: boolean}) {
  return (
    <CheckoutInstructions
      title="Reservation and cancellation policy"
      instructions={reservationOnly ? [reservationCancellationInstruction] : [
        {
          title: "Pay within 24 hours",
          description: <>Pay the cash or online reservation fee <strong>within 24 hours of ordering</strong> to avoid automatic cancellation.</>,
        },
        reservationCancellationInstruction,
        {
          title: "Fully paid orders",
          description: <><strong>Fully paid orders cannot be cancelled for a change of mind.</strong> If a fully paid purchase is cancelled, you can request an exchange for a different in-stock outfit in the same category. Pay any price difference for a higher-priced outfit at handover. Lower-priced outfits carry no refund.</>,
        },
      ]}
    />
  );
}

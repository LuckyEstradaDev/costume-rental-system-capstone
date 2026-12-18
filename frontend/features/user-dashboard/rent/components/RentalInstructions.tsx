import {RENTAL_RETURN_WINDOW_DAYS} from "@/lib/rental";
import {CheckoutInstructions} from "@/features/user-dashboard/cart/components/CheckoutInstructions";

export function RentalInstructions() {
  const instructions = [
    {
      title: "Handle your outfit with care",
      description:
        "Return the outfit in the same condition as when you picked it up.",
    },
    {
      title: "Return on time",
      description: `Return the outfit within ${RENTAL_RETURN_WINDOW_DAYS} days after your event date.`,
    },
    {
      title: "Overdue penalty",
      description:
        "If you miss the agreed return time, staff assess one late fee per order and record the amount and reason. The fee is due at return and can apply alongside a damage purchase.",
    },
    {
      title: "Required purchase for damage",
      description:
        "If staff confirm you damaged an outfit, you must buy that copy at the standalone purchase price locked at booking. Your rental payment for that copy and any eligible cash deposit go toward the purchase. We return unused deposit cash and hold the outfit until you pay the balance and any late fee.",
    },
  ];

  return (
    <CheckoutInstructions title="Rental instructions" instructions={instructions} />
  );
}

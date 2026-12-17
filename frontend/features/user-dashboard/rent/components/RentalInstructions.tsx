import {AlarmClock, CalendarClock, HeartHandshake, ShieldAlert} from "lucide-react";
import {RENTAL_RETURN_WINDOW_DAYS} from "@/lib/rental";
import {CheckoutInstructions} from "@/features/user-dashboard/cart/components/CheckoutInstructions";

export function RentalInstructions() {
  const instructions = [
    {
      icon: HeartHandshake,
      title: "Handle your outfit with care",
      description:
        "Please handle the outfit with care and return it in the same condition as when it was picked up.",
    },
    {
      icon: CalendarClock,
      title: "Return on time",
      description: `Your return date is set to ${RENTAL_RETURN_WINDOW_DAYS} days after your event date. Please return the outfit by then.`,
    },
    {
      icon: AlarmClock,
      title: "Overdue penalty",
      description:
        "Staff assess one late return fee per rental order after the agreed return time and record the amount and reason. A late fee can apply alongside a damage purchase. Payment is due at return.",
    },
    {
      icon: ShieldAlert,
      title: "Required purchase for damage",
      description:
        "If staff confirm you damaged an outfit during the rental, you must buy that copy at its standalone purchase price locked at booking. Your rental payment for that copy is credited toward the price. Any eligible cash deposit is applied to the purchase balance and unused cash is returned. We hold the outfit until the purchase balance and any late fee are paid.",
    },
  ];

  return (
    <CheckoutInstructions title="Rental instructions" instructions={instructions} />
  );
}

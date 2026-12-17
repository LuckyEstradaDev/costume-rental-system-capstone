import {StatusBadge} from "@/components/ui/status-badge";
import type {DamageCase} from "./damageApi";

export const damageSourceLabels: Record<DamageCase["source"], string> = {
  "rental-return": "Rental return",
  "purchase-exchange": "Purchase exchange",
  inventory: "Inventory inspection",
};

export const damageConditionPresentation = {
  processing: {status: "pending", label: "Hold pending"},
  held: {status: "held", label: "On hold"},
  repairing: {status: "in progress", label: "Restoring stock"},
  repaired: {status: "success", label: "Repaired"},
  retired: {status: "retired", label: "Retired"},
  purchased: {status: "paid", label: "Purchased by customer as damage penalty"},
} satisfies Record<DamageCase["condition"], {status: string; label: string}>;

export function DamageConditionBadge({condition}: {condition: DamageCase["condition"]}) {
  return <StatusBadge {...damageConditionPresentation[condition]} />;
}

export function DamagePaymentBadge({entry}: {entry: DamageCase}) {
  if (entry.waived) return <StatusBadge label="Purchase penalty waived" />;
  if (entry.condition === "purchased") return <StatusBadge status="paid" label="Paid" />;
  if (entry.purchasePriceCents != null) return <StatusBadge status="pending" label="Purchase settlement pending" />;
  if (!entry.feeCents) return <StatusBadge label="No penalty" />;
  if (entry.condition === "processing") return <StatusBadge status="pending" label="Penalty pending" />;
  if (entry.balanceCents > 0) return <StatusBadge status="pending" label="Payment due" />;
  return <StatusBadge status="paid" label={entry.paidVia ? "Paid" : "No balance"} />;
}

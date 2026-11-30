import {useMutation, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Card} from "@/components/ui/card";
import {api} from "@/lib/axios";
import {formatCurrency, formatReadableDateTime} from "@/lib/formatters";
import Link from "next/link";
import {canExchangeUnit, exchangePath} from "../exchangePicker";
import type {Snapshot} from "../../cart/types/ISnapshot";

export interface PurchaseExchange {
  _id: string;
  itemIndex: number;
  replacement: Snapshot;
  status: "requested" | "exchanged" | "declined";
  requestedAt: string;
  reviewedAt?: string;
  reason?: string;
  restocked?: boolean;
  settlementCents?: number;
}

type Props = {
  order: {items: Snapshot[]; exchanges?: PurchaseExchange[]; status: string; referenceID?: string;
    payment?: {status?: string; paidAt?: string | Date} | null};
  staff?: boolean;
};

export function PurchaseExchanges({order, staff = false}: Props) {
  const client = useQueryClient();
  const exchanges = order.exchanges ?? [];
  const firstEligible = order.items.findIndex((_, index) => canExchangeUnit(order, index));
  const mutation = useMutation({
    mutationFn: async ({id, body}: {id: string; body: Record<string, unknown>}) => {
      const path = `/api/users/orders/details/${order.referenceID}/exchanges`;
      await api.patch(`${path}/${id}`, body);
    },
    onSuccess: async () => {
      await Promise.all(["user-order", "user-orders", "admin-order", "admin-orders", "dashboard-orders", "outfits", "outfit-stats"]
        .map(key => client.invalidateQueries({queryKey: [key]})));
    },
    onError: () => client.invalidateQueries({queryKey: ["outfits"]}),
  });
  const prompt = !staff && order.referenceID && firstEligible >= 0 ? (
    <section aria-label="Request an outfit exchange">
      <Button asChild className="h-auto max-w-full whitespace-normal py-2 text-center">
        <Link href={exchangePath(order.referenceID, firstEligible)}>Don&apos;t like the outfit? Send us an exchange request.</Link>
      </Button>
    </section>
  ) : null;
  if (!exchanges.length) return prompt;
  return <>{prompt}<Card className="space-y-4 p-5">
    <h2 className="text-xl font-semibold">Outfit exchanges</h2>
    {exchanges.map(entry => {
      const original = order.items[entry.itemIndex];
      const target = entry.replacement;
      const difference = entry.status === "requested"
        ? Math.round(target.price * 100) - Math.round(original.price * 100)
        : entry.settlementCents;
      const amount = formatCurrency(Math.abs(difference ?? 0) / 100);
      return <section key={entry._id} className="space-y-2">
        <p className="font-semibold">Exchange {entry.status === "exchanged" ? "completed" : entry.status}</p>
        <p>{[original?.name, original?.color, original?.size].join(" · ")} → {[target.name, target.color, target.size].join(" · ")} (1 unit)</p>
        <p className="text-muted-foreground">{formatReadableDateTime(entry.reviewedAt ?? entry.requestedAt)} {entry.reason}</p>
        {difference !== undefined && <p>{difference === 0 ? "Even exchange" : entry.status === "requested"
          ? (difference > 0 ? "Due from customer: " : "Due back to customer: ") + amount
          : (difference > 0 ? "Collected: " : "Returned to customer: ") + amount}</p>}
        {staff && entry.status === "requested" && <form className="space-y-2" onSubmit={event => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const decision = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
          mutation.mutate({id: entry._id, body: {decision, reason: values.get("reason"), restock: values.has("restock"), settlementCents: values.has("settled") ? difference : 0}});
        }}>
          {!!difference && <label className="flex items-center gap-2"><input name="settled" type="checkbox" required />
            {difference > 0 ? "I collected " : "I returned "}{amount} in person</label>}
          {order.status === "received" && <label className="flex items-center gap-2"><input name="restock" type="checkbox" />Return original unit to sellable stock</label>}
          <Input name="reason" maxLength={500} aria-label="Reason for declining" placeholder="Reason if declining" />
          <div className="flex gap-2"><Button value="complete" disabled={mutation.isPending || (order.status !== "cancelled" && order.status !== "received")}>Confirm handover</Button>
          <Button variant="outline" formNoValidate value="decline" disabled={mutation.isPending}>Decline</Button></div>
          {order.status !== "received" && order.status !== "cancelled" && <p>Record pickup at handover before confirming the exchange.</p>}
        </form>}
      </section>;
    })}
    {mutation.isError && <p role="alert" className="text-destructive">{isAxiosError(mutation.error) ? mutation.error.response?.data?.message ?? "Unable to update exchange." : "Unable to update exchange."}</p>}
  </Card></>;
}

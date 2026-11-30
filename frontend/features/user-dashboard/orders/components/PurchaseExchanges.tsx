import {useMutation, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {api} from "@/lib/axios";
import {formatCurrency, formatReadableDateTime} from "@/lib/formatters";
import Image from "next/image";
import {ArrowRight} from "lucide-react";
import {getColorValue} from "@/features/admin-dashboard/inventory-tab/constants/constants";
import {countPickedUnits} from "../exchangePicker";
import {getSafeOrderImageSrc} from "../utils/image";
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
  if (!exchanges.length) return null;
  return <section className="min-w-0 space-y-4 rounded-lg border border-border/50 bg-background p-5 md:p-6">
    <h2 className="text-xl font-semibold text-primary md:text-2xl">Outfit exchanges</h2>
    {exchanges.map(entry => {
      const original = order.items[entry.itemIndex];
      const target = entry.replacement;
      const pendingDecision = mutation.isPending && mutation.variables?.id === entry._id
        ? mutation.variables.body.decision
        : null;
      const picked = countPickedUnits(order, entry.itemIndex);
      const difference = entry.status === "requested" && original
        ? Math.round(target.price * 100) - Math.round(original.price * 100)
        : entry.settlementCents;
      const amount = formatCurrency(Math.abs(difference ?? 0) / 100);
      return <section key={entry._id} className="space-y-2">
        <div className="grid items-center gap-4 py-2 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-6">
          <ExchangeOutfit label="Original outfit" item={original} />
          <ArrowRight aria-label="Exchanges to" className="ml-10 size-6 rotate-90 text-primary md:ml-0 md:rotate-0" />
          <ExchangeOutfit label="Replacement outfit" item={target} />
        </div>
        <p className="text-base text-foreground">
          {target.quantity} {target.quantity === 1 ? "unit" : "units"} in this request
          {original && <> · {picked} of {original.quantity} replacements picked for this outfit</>}
        </p>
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
          <div className="flex flex-wrap gap-2">
            <Button value="complete" loading={pendingDecision === "complete"} disabled={mutation.isPending || (order.status !== "cancelled" && order.status !== "received")}>
              Confirm handover
            </Button>
            <Button variant="outline" formNoValidate value="decline" loading={pendingDecision === "decline"} disabled={mutation.isPending}>
              Decline
            </Button>
          </div>
          {order.status !== "received" && order.status !== "cancelled" && <p>Record pickup at handover before confirming the exchange.</p>}
        </form>}
      </section>;
    })}
    {mutation.isError && <p role="alert" className="text-destructive">{isAxiosError(mutation.error) ? mutation.error.response?.data?.message ?? "Unable to update exchange." : "Unable to update exchange."}</p>}
  </section>;
}

function ExchangeOutfit({label, item}: {label: string; item?: Snapshot}) {
  return (
    <div className="flex min-w-0 items-start gap-4">
      <div className="relative size-24 shrink-0 overflow-hidden rounded-lg bg-muted sm:size-28">
        <Image
          src={getSafeOrderImageSrc(item?.imageURL)}
          alt={item?.imageURL ? item.name : ""}
          fill
          sizes="(min-width: 640px) 112px, 96px"
          className="object-cover"
        />
      </div>
      <div className="min-w-0 space-y-1">
        <p className="text-base text-muted-foreground">{label}</p>
        <h3 className="break-words text-lg font-semibold text-primary">
          {item?.name || "Outfit unavailable"}
        </h3>
        {item && (
          <div className="flex items-center gap-2 text-base text-foreground">
            {item.color && (
              <span
                role="img"
                aria-label={`Color: ${item.color}`}
                title={item.color}
                className="size-5 shrink-0 rounded-full border border-border"
                style={{backgroundColor: getColorValue(item.color)}}
              />
            )}
            {item.size && <span>{item.size}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

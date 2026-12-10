import {useId, useState} from "react";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {AlertDialogComponent} from "@/components/AlertDialog";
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

type ExchangeDecision =
  | {decision: "complete"; settlementCents: number}
  | {decision: "decline"; reason: string};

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
    mutationFn: async ({ids, body}: {ids: string[]; body: ExchangeDecision}) => {
      const path = `/api/users/orders/details/${order.referenceID}/exchanges`;
      await api.patch(`${path}/${ids[0]}`, {...body, exchangeIds: ids});
    },
    onSuccess: async () => {
      await Promise.all(["user-order", "user-orders", "admin-order", "admin-orders", "dashboard-orders", "outfits", "outfit-stats", "payments"]
        .map(key => client.invalidateQueries({queryKey: [key]})));
    },
    onError: () => client.invalidateQueries({queryKey: ["outfits"]}),
  });
  if (!exchanges.length) return null;
  const grouped = new Map<string, PurchaseExchange[]>();
  for (const entry of exchanges) {
    const {outfitId, variantId, size, price} = entry.replacement;
    const key = JSON.stringify([entry.itemIndex, outfitId, variantId, size, price, entry.status, entry.reason]);
    const group = grouped.get(key);
    if (group) group.push(entry);
    else grouped.set(key, [entry]);
  }
  return <section className="min-w-0 space-y-4 rounded-lg border border-border/50 bg-background p-5 md:p-6">
    <h2 className="text-xl font-semibold text-primary md:text-2xl">Outfit exchanges</h2>
    {[...grouped.entries()].map(([key, entries]) => {
      const entry = entries[0];
      const original = order.items[entry.itemIndex];
      const quantity = entries.reduce((total, exchange) => total + exchange.replacement.quantity, 0);
      const target = {...entry.replacement, quantity};
      const picked = countPickedUnits(order, entry.itemIndex);
      const difference = entry.status === "requested" && original
        ? (Math.round(target.price * 100) - Math.round(original.price * 100)) * quantity
        : entries.some((exchange) => exchange.settlementCents !== undefined)
          ? entries.reduce((total, exchange) => total + (exchange.settlementCents ?? 0), 0)
          : undefined;
      const amount = formatCurrency(Math.abs(difference ?? 0) / 100);
      return <section key={key} className="space-y-2">
        <div className="grid items-center gap-4 py-2 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-6">
          <ExchangeOutfit label="Original outfit" item={original} />
          <ArrowRight aria-label="Exchanges to" className="ml-10 size-6 rotate-90 text-primary md:ml-0 md:rotate-0" />
          <ExchangeOutfit label="Replacement outfit" item={target} />
        </div>
        <p className="text-base text-foreground">Quantity: {quantity}</p>
        {original && original.quantity > 1 && (
          <p className="text-base text-foreground">
            Replacements selected for {picked} of {original.quantity} outfits.
          </p>
        )}
        <p className="text-muted-foreground">{formatReadableDateTime(entry.reviewedAt ?? entry.requestedAt)}</p>
        {entry.reason && <p>Reason for decline: {entry.reason}</p>}
        {difference !== undefined && <p>{difference === 0 ? "Even exchange" : entry.status === "requested"
          ? (difference > 0 ? "Customer pays " : "Customer receives ") + amount
          : (difference > 0 ? "Collected: " : "Returned to customer: ") + amount}</p>}
        {entry.status === "requested" && original && difference !== undefined && difference !== 0 && (
          <p className="text-muted-foreground">
            The original outfit cost {formatCurrency(original.price)} per unit and the replacement costs {formatCurrency(target.price)} per unit.
            {" "}{difference > 0 ? "The customer pays the difference." : "The customer gets the difference back."}
          </p>
        )}
        {staff && entry.status === "requested" && (
          <ExchangeReviewActions
            orderStatus={order.status}
            difference={difference}
            amount={amount}
            busy={mutation.isPending}
            submit={async (body) => {
              await mutation.mutateAsync({ids: entries.map(({_id}) => _id), body});
            }}
          />
        )}
      </section>;
    })}
  </section>;
}

function ExchangeReviewActions({
  orderStatus,
  difference,
  amount,
  busy,
  submit,
}: {
  orderStatus: string;
  difference?: number;
  amount: string;
  busy: boolean;
  submit: (decision: ExchangeDecision) => Promise<void>;
}) {
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const canConfirm = orderStatus === "cancelled";
  const settlementLabel = difference
    ? (difference > 0 ? "I collected " : "I returned ") + amount + " in person."
    : undefined;
  const errorMessage = error && <p role="alert" className="text-destructive">{error}</p>;

  const submitDecision = async (decision: ExchangeDecision) => {
    setError("");
    try {
      await submit(decision);
    } catch (error) {
      setError(
        (isAxiosError(error) && error.response?.data?.message) ||
          "Unable to update exchange. Try again.",
      );
      throw error;
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <AlertDialogComponent
          title="Confirm exchange handover?"
          description="Confirm that the customer received the replacement outfit."
          actionLabel="Confirm handover"
          actionDisabled={busy || !canConfirm}
          confirmationLabel={settlementLabel}
          content={errorMessage}
          action={() => submitDecision({
            decision: "complete",
            settlementCents: difference ?? 0,
          })}
        >
          <Button type="button" disabled={busy || !canConfirm} onClick={() => setError("")}>Confirm handover</Button>
        </AlertDialogComponent>
        <AlertDialogComponent
          title="Decline this exchange?"
          description="Tell the customer why their exchange was declined."
          actionLabel="Decline exchange"
          actionDisabled={busy || !reason.trim()}
          action={() => submitDecision({decision: "decline", reason: reason.trim()})}
          content={
            <div className="space-y-2">
              <label htmlFor={reasonId}>Reason for declining</label>
              <Input id={reasonId} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} disabled={busy} required />
              {errorMessage}
            </div>
          }
        >
          <Button type="button" variant="outline" disabled={busy} onClick={() => setError("")}>Decline</Button>
        </AlertDialogComponent>
      </div>
      {!canConfirm && <p>The order must be cancelled before confirming the exchange.</p>}
    </div>
  );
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

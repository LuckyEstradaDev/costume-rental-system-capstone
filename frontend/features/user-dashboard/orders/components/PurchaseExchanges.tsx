import {useId, useState} from "react";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {AlertDialogComponent} from "@/components/AlertDialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {StatusBadge} from "@/components/ui/status-badge";
import {api} from "@/lib/axios";
import {formatCurrency, formatReadableDateTime} from "@/lib/formatters";
import Image from "next/image";
import {ArrowRight} from "lucide-react";
import {getColorValue} from "@/features/admin-dashboard/inventory-tab/constants/constants";
import {countPickedUnits, exchangeDifferenceCents} from "../exchangePicker";
import {getSafeOrderImageSrc} from "../utils/image";
import {DamageInspectionDialog} from "@/features/damage/DamageInspectionDialog";
import {useInspectionContext, useOrderDamage} from "@/features/damage/damageApi";
import type {Snapshot} from "../../cart/types/ISnapshot";

type ExchangeDecision =
  | {decision: "complete"; collectedDifferenceCents: number}
  | {decision: "decline"; reason: string};

export interface PurchaseExchange {
  _id: string;
  itemIndex: number;
  replacement: Snapshot;
  status: "requested" | "held" | "exchanged" | "declined";
  inspectionId?: string;
  originalUnits?: number[];
  requestedAt: string;
  reviewedAt?: string;
  reason?: string;
  restocked?: boolean;
  settlementCents?: number;
  damagedQuantity?: number;
}

type Props = {
  order: {_id?: string; items: Snapshot[]; exchanges?: PurchaseExchange[]; status: string; referenceID?: string;
    receivedAt?: string | Date; cancelledFrom?: string;
    payment?: {status?: string; paidAt?: string | Date} | null};
  staff?: boolean;
};

export function PurchaseExchanges({order, staff = false}: Props) {
  const client = useQueryClient();
  const exchanges = order.exchanges ?? [];
  const inspection = useInspectionContext(staff ? order._id : undefined);
  const cases = useOrderDamage(staff ? order._id ?? "" : "");
  const neverLeftShop = order.status === "cancelled" && !order.receivedAt && order.cancelledFrom !== "received";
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
    const key = JSON.stringify([entry.itemIndex, outfitId, variantId, size, price, entry.status, entry.reason, entry.status === "requested" || entry.status === "held" ? entry._id : undefined]);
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
      const differenceCents = original ? exchangeDifferenceCents(target.price, original.price, quantity) : 0;
      const picked = countPickedUnits(order, entry.itemIndex);
      const ids = entries.map(({_id}) => _id);
      const unavailableTags = exchanges.filter((other) => other._id !== entry._id && other.itemIndex === entry.itemIndex &&
        (other.status !== "declined" || other.damagedQuantity))
        .flatMap((other) => other.originalUnits ?? []);
      const photosRecorded = inspection.data?.photographedReplacements.includes(entry._id) ?? false;
      const anyUnpaid = cases.data?.some((damage) => damage.exchangeId && ids.includes(damage.exchangeId) &&
        (damage.balanceCents > 0 || damage.condition === "processing"));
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
        {entry.reason && <p>{entry.reason}</p>}
        {entries.some((exchange) => exchange.damagedQuantity) && <p className="text-sm">
          Damaged copies declined: {entries.reduce((total, exchange) => total + (exchange.damagedQuantity ?? 0), 0)}
        </p>}
        {(entry.status === "requested" || entry.status === "held") && differenceCents > 0 && (
          <p className="text-muted-foreground">Due at handover: {formatCurrency(differenceCents / 100)}</p>
        )}
        <StatusBadge status={entry.status} label={entry.status === "held" ? "Replacement on hold" : undefined} />
        {staff && order._id && entry.status === "requested" && inspection.data && (
          <DamageInspectionDialog orderId={order._id} items={order.items} context={inspection.data} mode="exchange" exchange={{
            id: entry._id, itemIndex: entry.itemIndex, quantity, noReturn: neverLeftShop,
            claimed: Boolean(entry.inspectionId), unavailableTags,
          }} />
        )}
        {staff && order._id && entry.status === "held" && inspection.data && !photosRecorded && (
          <DamageInspectionDialog orderId={order._id} items={[entry.replacement]} context={{...inspection.data, evidence: []}}
            mode="replacement" exchange={{
              id: entry._id, itemIndex: 0, quantity, noReturn: false, claimed: false, unavailableTags: [],
            }} />
        )}
        {staff && ((entry.status === "requested" && !entry.inspectionId) || entry.status === "held") && (
          <ExchangeReviewActions
            held={entry.status === "held"}
            canConfirm={cases.isSuccess && !anyUnpaid && photosRecorded}
            handoverHint={anyUnpaid ? "Confirm the full damage payment before handing over the replacement."
              : !photosRecorded ? "Record the replacement photos before handing it over." : undefined}
            busy={mutation.isPending}
            differenceCents={differenceCents}
            submit={async (body) => {await mutation.mutateAsync({ids, body});}}
          />
        )}
      </section>;
    })}
  </section>;
}

function ExchangeReviewActions({
  held,
  canConfirm,
  handoverHint,
  busy,
  differenceCents,
  submit,
}: {
  held: boolean;
  canConfirm: boolean;
  handoverHint?: string;
  busy: boolean;
  differenceCents: number;
  submit: (decision: ExchangeDecision) => Promise<void>;
}) {
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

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
        {held ? <AlertDialogComponent
          title="Release the replacement outfit?"
          description={differenceCents > 0
            ? `Confirm that you collected ${formatCurrency(differenceCents / 100)} and handed over the replacement outfit.`
            : "Confirm that the customer received the replacement outfit."}
          actionLabel={differenceCents > 0 ? "Confirm payment and release" : "Release replacement"}
          actionDisabled={busy || !canConfirm}
          content={errorMessage}
          action={() => submitDecision({decision: "complete", collectedDifferenceCents: differenceCents})}
        >
          <Button type="button" disabled={busy || !canConfirm} onClick={() => setError("")}>Release replacement</Button>
        </AlertDialogComponent> : <AlertDialogComponent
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
          <Button type="button" variant="outline" disabled={busy} onClick={() => setError("")}>Decline exchange</Button>
        </AlertDialogComponent>}
      </div>
      {held && handoverHint && <p className="text-sm text-muted-foreground">{handoverHint}</p>}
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

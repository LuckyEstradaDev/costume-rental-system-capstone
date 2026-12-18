import {useId, useState, type ComponentProps} from "react";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {AlertDialogComponent} from "@/components/AlertDialog";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {StatusBadge} from "@/components/ui/status-badge";
import {api} from "@/lib/axios";
import {formatCurrency, formatReadableDateTime} from "@/lib/formatters";
import {cn} from "@/lib/utils";
import {ArrowRight, Camera, ChevronDown, CircleX, ClipboardCheck, PackageCheck, type LucideIcon} from "lucide-react";
import {OrderDetailField, OrderDetailPanel} from "@/features/reusable/OrderDetailPanel";
import {exchangeDifferenceCents} from "../exchangePicker";
import {GarmentSelectionCards} from "./GarmentSelectionCards";
import {OrderGarmentCardContent} from "./OrderGarmentCardContent";
import {DamageInspectionDialog} from "@/features/damage/DamageInspectionDialog";
import {DamagePhotoList} from "@/features/damage/DamagePhotoList";
import {useInspectionContext, useOrderDamage} from "@/features/damage/damageApi";
import type {Snapshot} from "../../cart/types/ISnapshot";

type ExchangeDecision =
  | {decision: "complete"; collectedDifferenceCents: number}
  | {decision: "decline"; reason: string; units: number[]};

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
  damagePhotos?: string[];
}

type Props = {
  order: {_id?: string; items: Snapshot[]; exchanges?: PurchaseExchange[]; status: string; referenceID?: string;
    receivedAt?: string | Date; cancelledFrom?: string;
    payment?: {status?: string; paidAt?: string | Date} | null};
  staff?: boolean;
};

export function PurchaseExchanges({order, staff = false}: Props) {
  const client = useQueryClient();
  const accordionName = useId();
  const [activeCaseId, setActiveCaseId] = useState<string>();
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
  const rows = exchanges.map((entry) => {
    const key = entry._id;
    const original = order.items[entry.itemIndex];
    const target = entry.replacement;
    const quantity = target.quantity;
    const differenceCents = original ? exchangeDifferenceCents(target.price, original.price, quantity) : 0;
    const originalUnits = entry.originalUnits?.length ? entry.originalUnits : inspection.data?.exchangeUnits?.[entry._id] ?? [];
    const canInspect = neverLeftShop || Boolean(entry.inspectionId) || originalUnits.length === quantity;
    const photosRecorded = inspection.data?.photographedReplacements.includes(entry._id) ?? false;
    const anyUnpaid = cases.data?.some((damage) => damage.exchangeId === entry._id &&
      (damage.balanceCents > 0 || damage.condition === "processing"));
    const damagedQuantity = entry.damagedQuantity ?? 0;
    const damagePhotos = entry.damagePhotos ?? [];
    const copyCount = Math.max(originalUnits.length, quantity + (entry.status === "declined" ? 0 : damagedQuantity));
    const status = <StatusBadge status={entry.status} label={entry.status === "held" ? "Replacement on hold" : undefined} />;
    const outfitLabel = `${original?.name ?? "Original outfit"} → ${target.name}`;
    const content = (
      <div className="space-y-4 pt-4">
        <ExchangeOutfitCards original={original} replacement={target} />
        <dl className="space-y-3">
          <OrderDetailField label="Requested on" value={formatReadableDateTime(entry.requestedAt)} />
          {entry.reviewedAt && <OrderDetailField label="Reviewed on" value={formatReadableDateTime(entry.reviewedAt)} />}
          {damagedQuantity > 0 && <OrderDetailField label="Damaged copies declined" value={damagedQuantity} />}
          {entry.reason && <OrderDetailField label={damagedQuantity ? "Damage decline reason" : "Decline reason"}
            value={<span className="whitespace-pre-line">{entry.reason}</span>} />}
          {damagePhotos.length > 0 && <OrderDetailField label="Damage photos"
            value={<DamagePhotoList photos={damagePhotos} label="Exchange damage photo" />} />}
          {(entry.status === "requested" || entry.status === "held") && differenceCents > 0 && (
            <OrderDetailField label={copyCount > 1 ? "Exchange total due at handover" : "Due at handover"}
              value={formatCurrency(differenceCents / 100)} />
          )}
        </dl>
      </div>
    );
    const manageable = staff && (entry.status === "requested" || entry.status === "held");
    const management = manageable && (
      <div key={key} className="grid grid-cols-2 gap-3">
          {!inspection.data && <p className="col-span-full text-sm text-muted-foreground">
            {inspection.isError ? "Unable to load garment inspection." : "Loading garment inspection…"}
          </p>}
          {entry.status === "requested" && canInspect && order._id && inspection.data && (
            <DamageInspectionDialog orderId={order._id} items={order.items} context={inspection.data} mode="exchange" backLabel="Back to case" exchange={{
              id: entry._id, itemIndex: entry.itemIndex, quantity, noReturn: neverLeftShop,
              claimed: Boolean(entry.inspectionId), originalUnits,
            }} trigger={<ExchangeActionCard icon={ClipboardCheck}>
              {entry.inspectionId ? "Resume inspection" : neverLeftShop ? "Reserve replacement" : "Inspect returned garments"}
            </ExchangeActionCard>} />
          )}
          {entry.status === "held" && !photosRecorded && order._id && inspection.data && (
            <DamageInspectionDialog orderId={order._id} items={[entry.replacement]} context={{...inspection.data, evidence: []}}
              mode="replacement" backLabel="Back to case" exchange={{
                id: entry._id, itemIndex: 0, quantity, noReturn: false, claimed: false,
              }} trigger={<ExchangeActionCard icon={Camera}>Photograph replacement</ExchangeActionCard>} />
          )}
          {(entry.status === "held" || (entry.status === "requested" && !entry.inspectionId &&
              original && originalUnits.length === quantity)) && (
            <ExchangeReviewActions
              held={entry.status === "held"}
              original={original}
              replacement={target}
              originalUnits={originalUnits}
              canConfirm={cases.isSuccess && !anyUnpaid && photosRecorded}
              handoverHint={anyUnpaid ? "Confirm the full damage payment before handing over the replacement."
                : !photosRecorded ? "Record the replacement photos before handing it over." : undefined}
              busy={mutation.isPending}
              differenceCents={differenceCents}
              submit={async (body) => {await mutation.mutateAsync({ids: [entry._id], body});}}
            />
          )}
      </div>
    );

    const details = Array.from({length: copyCount}, (_, index) => {
      const unit = originalUnits[index];
      const copyLabel = unit !== undefined && (copyCount > 1 || (original?.quantity ?? 0) > 1)
        ? `Item #${unit}`
        : copyCount > 1 ? `Item ${index + 1} of ${copyCount}` : undefined;
      return <article key={`${key}:${index}`} className="py-4 first:pt-0 last:pb-0">
      <details name={accordionName} className="group">
        <summary onClick={staff ? () => setActiveCaseId(entry._id) : undefined}
          className="flex cursor-pointer list-none items-center gap-3 rounded-sm focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="block break-words font-semibold text-primary">{outfitLabel}</span>
              {copyLabel && <span className="block text-sm text-muted-foreground">{copyLabel}</span>}
            </span>
            {status}
          </div>
          <ChevronDown aria-hidden className="size-5 shrink-0 text-primary motion-safe:transition-transform group-open:rotate-180" />
        </summary>
        {content}
      </details>
      </article>;
    });
    return {details, management, id: entry._id};
  });
  const manageableCases = rows.filter(({management}) => management);
  const activeCase = activeCaseId
    ? manageableCases.find(({id}) => id === activeCaseId)
    : manageableCases[0];

  return <OrderDetailPanel title="Outfit exchanges" customContent action={activeCase && (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button">Manage Case</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Manage exchange case</DialogTitle>
          <DialogDescription className="sr-only">Choose an exchange action.</DialogDescription>
        </DialogHeader>
        {activeCase.management}
      </DialogContent>
    </Dialog>
  )}>
    <div className="divide-y divide-border/50">
      {rows.flatMap(({details}) => details)}
    </div>
  </OrderDetailPanel>;
}

function ExchangeReviewActions({
  held,
  original,
  replacement,
  originalUnits,
  canConfirm,
  handoverHint,
  busy,
  differenceCents,
  submit,
}: {
  held: boolean;
  original?: Snapshot;
  replacement: Snapshot;
  originalUnits: number[];
  canConfirm: boolean;
  handoverHint?: string;
  busy: boolean;
  differenceCents: number;
  submit: (decision: ExchangeDecision) => Promise<void>;
}) {
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [chosenUnits, setChosenUnits] = useState<number[]>([]);
  const selectedUnits = originalUnits.filter((unit) => chosenUnits.includes(unit));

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
    <>
        {held ? <AlertDialogComponent
          title="Release the replacement outfit?"
          description={differenceCents > 0
            ? `Confirm that you collected ${formatCurrency(differenceCents / 100)} and handed over the replacement outfit.`
            : "Confirm that the customer received the replacement outfit."}
          actionLabel={differenceCents > 0 ? "Confirm payment and release" : "Release replacement"}
          cancelLabel="Back to case"
          actionDisabled={busy || !canConfirm}
          content={
            <>
              <ExchangeOutfitCards original={original} replacement={replacement} />
              {errorMessage}
            </>
          }
          action={() => submitDecision({decision: "complete", collectedDifferenceCents: differenceCents})}
        >
          <ExchangeActionCard icon={PackageCheck} disabled={busy || !canConfirm} onClick={() => setError("")}>
            Release replacement
          </ExchangeActionCard>
        </AlertDialogComponent> : <AlertDialogComponent
          title="Decline garments in this exchange"
          description="Choose the garments to decline and give the customer a reason."
          actionLabel="Decline selected garments"
          cancelLabel="Back to case"
          actionDisabled={busy || !selectedUnits.length || !reason.trim()}
          action={() => submitDecision({decision: "decline", reason: reason.trim(), units: selectedUnits})}
          content={
            <div className="space-y-2">
              {original && (
                <GarmentSelectionCards cards={originalUnits.map((unit) => ({key: unit, unit, item: original}))}
                  selected={selectedUnits} disabled={busy}
                  onToggle={(unit) => setChosenUnits((units) => units.includes(unit)
                    ? units.filter((selected) => selected !== unit) : [...units, unit])} />
              )}
              {selectedUnits.length > 0 && (
                <div className="space-y-2">
                  <label htmlFor={reasonId}>Reason for declining</label>
                  <Input id={reasonId} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} disabled={busy} required />
                </div>
              )}
              {errorMessage}
            </div>
          }
        >
          <ExchangeActionCard icon={CircleX} disabled={busy} onClick={() => {
            setError("");
            setReason("");
            setChosenUnits([]);
          }}>
            Decline for another reason
          </ExchangeActionCard>
        </AlertDialogComponent>}
      {held && handoverHint && <p className="col-span-full text-sm text-muted-foreground">{handoverHint}</p>}
    </>
  );
}

function ExchangeActionCard({icon: Icon, children, className, ...props}: ComponentProps<"button"> & {icon: LucideIcon}) {
  return (
    <button
      type="button"
      className={cn(
        "flex min-w-0 flex-col items-center gap-1.5 rounded-xl border border-border bg-background p-3 text-center transition-colors outline-none",
        "enabled:hover:border-primary/40 enabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
        "data-[state=open]:border-primary data-[state=open]:bg-muted data-[state=open]:ring-1 data-[state=open]:ring-primary/40",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span className="grid size-9 place-items-center rounded-full bg-muted">
        <Icon aria-hidden className="size-4.5 text-primary" />
      </span>
      <span className="text-xs font-semibold leading-tight text-foreground">{children}</span>
    </button>
  );
}

function ExchangeOutfitCards({original, replacement}: {original?: Snapshot; replacement: Snapshot}) {
  return (
    <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-2 sm:gap-4">
      {[{label: "Original outfit", item: original}, {label: "Replacement outfit", item: replacement}].map(({label, item}, index) => (
        <div key={label} className={cn("row-start-1 flex min-w-0 flex-col gap-1", index === 0 ? "col-start-1" : "col-start-3")}>
          <p className="text-sm font-medium">{label}</p>
          <div className="flex-1 overflow-hidden rounded-lg border border-border bg-background">
            {item ? <OrderGarmentCardContent item={item} /> : <p className="p-3 text-sm">Outfit unavailable</p>}
          </div>
        </div>
      ))}
      <ArrowRight aria-hidden="true" className="col-start-2 row-start-1 size-4 self-center text-muted-foreground sm:size-5" />
    </div>
  );
}

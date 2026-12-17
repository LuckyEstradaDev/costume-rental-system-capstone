"use client";
import {FileUpload} from "@/components/FileUpload";

import {useId, useState, type FormEvent, type ReactElement} from "react";
import {ChevronDown, CircleCheck, Clock, SkipForward, TriangleAlert} from "lucide-react";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {AdminSelectionCards, type AdminSelectionOption} from "@/features/admin-dashboard/components/AdminSelectionCards";
import {getColorValue} from "@/features/admin-dashboard/inventory-tab/constants/constants";
import {api} from "@/lib/axios";
import {formatCurrency} from "@/lib/formatters";
import {DamagePhotoList} from "./DamagePhotoList";
import {damageError, damageOrderPath, refreshDamage, uploadDamagePhotos, type InspectionContext} from "./damageApi";

type Item = {name: string; quantity: number; color: string; size: string;
  damagePurchasePriceCents?: number; damageRentalCreditCents?: number};
type Exchange = {id: string; itemIndex: number; quantity: number; noReturn: boolean; claimed: boolean; unavailableTags: number[]};
type Outcome = "" | "pass" | "damage";
const inspectionOutcomes: AdminSelectionOption<Outcome>[] = [
  {value: "pass", label: "Pass inspection", icon: CircleCheck},
  {value: "damage", label: "Record damage and hold copy", icon: TriangleAlert},
];
type Row = {
  files: File[];
  outcome: Outcome;
  area: string;
  description: string;
  fee: string;
  reason: string;
};
const emptyRow: Row = {
  files: [], outcome: "", area: "", description: "", fee: "", reason: "",
};

const cents = (value: string) => Math.round(Number(value || 0) * 100);

export function DamageInspectionDialog({orderId, items, mode, context, exchange, trigger, activateRental}: {
  orderId: string;
  items: Item[];
  mode: "handover" | "return" | "exchange" | "replacement";
  context: InspectionContext;
  exchange?: Exchange;
  trigger?: ReactElement;
  activateRental?: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [expandedItem, setExpandedItem] = useState<string | null>();
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [reviewingReturn, setReviewingReturn] = useState(false);
  const [confirmedDeposits, setConfirmedDeposits] = useState<Record<string, string>>({});
  const [photosSaved, setPhotosSaved] = useState(false);
  const [lateFee, setLateFee] = useState("");
  const [lateFeeReason, setLateFeeReason] = useState("");
  const cashId = useId();
  const client = useQueryClient();
  const handover = mode === "handover" || mode === "replacement";
  const currentCash = mode === "return" ? context.cashDepositCents : 0;
  const purchasePolicy = mode === "return" && context.rentalPenaltyPolicy;
  const lateReturn = mode === "return" && context.lateReturn;
  const declineDamage = mode === "exchange" && context.exchangeRejectsDamage;
  const resuming = exchange?.claimed || (mode === "return" && context.returnPending);
  const units = items.flatMap((item, itemIndex) => {
    if (exchange && itemIndex !== exchange.itemIndex) return [];
    return Array.from({length: item.quantity}, (_, index) => index + 1)
      .filter((unit) => !exchange?.unavailableTags.includes(unit))
      .map((unit) => {
        const key = `${itemIndex}:${unit}`;
        return {key, itemIndex, unit, item, row: rows[key] ?? emptyRow,
          before: context.evidence.find((evidence) => evidence.itemIndex === itemIndex && evidence.unit === unit)};
      });
  });
  const savedRentalHandover = Boolean(activateRental && (photosSaved || (units.length && context.evidence.length === units.length)));
  const selected = units.filter(({row}) => handover || row.outcome !== "");
  const selectedCount = exchange?.noReturn ? 0 : exchange?.quantity ?? units.length;
  const purchaseBalance = (item: Item) => Math.max(0, (item.damagePurchasePriceCents ?? 0) - (item.damageRentalCreditCents ?? 0));
  const penalties = selected.filter(({row, before}) => row.outcome === "damage" &&
    (purchasePolicy || (!declineDamage && before && cents(row.fee) > 0)));
  const damageTotal = penalties.reduce((sum, {item, row}) => sum + (purchasePolicy ? purchaseBalance(item) : cents(row.fee)), 0);
  const totalFees = damageTotal + (lateReturn ? cents(lateFee) : 0);
  const applied = Math.min(currentCash, damageTotal);
  const balanceDue = totalFees - applied;
  let unapplied = applied;
  const returnDeposits = (context.returnDeposits ?? []).map((deposit) => {
    const deducted = Math.min(deposit.cashCents, unapplied);
    unapplied -= deducted;
    return {...deposit, cashBack: deposit.cashCents - deducted};
  });
  const reviewedDeposits = resuming
    ? returnDeposits.filter(({type}) => context.needsLegacyIdConfirmation && type !== "Cash")
    : returnDeposits;
  const confirmationKey = (deposit: typeof returnDeposits[number]) =>
    JSON.stringify([context.depositRevision, deposit.description, deposit.cashBack, totalFees]);
  const requiredDeposits = reviewedDeposits.filter(({type, cashBack}) => type !== "Cash" || cashBack > 0);
  const confirmedIds = requiredDeposits.filter((deposit) =>
    confirmedDeposits[deposit.id] === confirmationKey(deposit)).map(({id}) => id);
  const isComplete = (row: Row, hasHandover: boolean) => {
    if (handover) return row.files.length > 0;
    if (row.outcome !== "damage") return row.outcome === "pass";
    if (purchasePolicy || declineDamage) {
      return row.files.length > 0 && !!row.area.trim() && !!row.description.trim() && (!purchasePolicy || !!row.reason.trim());
    }
    const fee = cents(row.fee);
    return row.files.length > 0 && !!row.area.trim() && !!row.description.trim() &&
      Number.isSafeInteger(fee) && fee >= 0 &&
      (fee === 0 || (hasHandover && !!row.reason.trim()));
  };
  const canSubmit = savedRentalHandover || resuming || exchange?.noReturn || (
    selected.length === selectedCount && selected.every(({row, before}) => isComplete(row, Boolean(before))) &&
    (!lateReturn || (lateFee !== "" && Number.isSafeInteger(cents(lateFee)) && cents(lateFee) >= 0 && !!lateFeeReason.trim()))
  );

  const save = useMutation({
    mutationFn: async () => {
      if (activateRental && savedRentalHandover) {
        await activateRental();
        return;
      }
      const path = mode === "exchange" ? `exchanges/${exchange?.id}/inspection`
        : mode === "replacement" ? `exchanges/${exchange?.id}/handover` : mode;
      const returnConfirmation = mode === "return" ? {
        depositRevision: context.depositRevision ?? null,
        expectedDepositCents: currentCash,
        confirmedDepositIds: confirmedIds,
      } : {};
      let body: Record<string, unknown> = returnConfirmation;
      if (!resuming && !exchange?.noReturn) {
        const evidence = [];
        for (const {itemIndex, unit, row, before} of selected) {
          const photos = row.files.length && (handover || row.outcome === "damage")
            ? await uploadDamagePhotos(row.files, orderId) : [];
          evidence.push(handover ? {itemIndex, unit, photos} : {
            itemIndex, unit, photos, damaged: row.outcome === "damage",
            area: row.outcome === "damage" ? row.area : "",
            description: row.outcome === "damage" ? row.description : "",
            feeReason: row.outcome === "damage" && (purchasePolicy || cents(row.fee) > 0) ? row.reason : "",
            feeCents: !purchasePolicy && !declineDamage && row.outcome === "damage" && before ? cents(row.fee) : 0,
          });
        }
        body = {
          units: evidence,
          ...returnConfirmation,
          ...(lateReturn && {lateFeeCents: cents(lateFee), lateFeeReason}),
        };
      }
      await api.post(`${damageOrderPath(orderId)}/${path}`, body);
      if (activateRental) {
        setPhotosSaved(true);
        await activateRental();
      }
    },
    onSuccess: async () => {
      await refreshDamage(client);
      setRows({});
      setConfirmedDeposits({});
      setReviewingReturn(false);
      setPhotosSaved(false);
      setLateFee("");
      setLateFeeReason("");
      setOpen(false);
    },
    onError: () => refreshDamage(client),
  });

  const name = mode === "replacement" ? "Photograph replacement" : handover ? "Photograph garments at handover"
    : mode === "return" ? "Inspect rental return" : exchange?.noReturn ? "Reserve replacement" : "Inspect returned garments";
  const actionLabel = activateRental ? (savedRentalHandover ? "Set active rent" : "Save photos and set active rent")
    : mode === "replacement" ? "Save replacement photos" : handover ? "Save handover photos"
    : mode === "return" ? "Mark as returned" : declineDamage && !exchange?.noReturn ? "Save exchange inspection" : "Reserve replacement";
  const title = reviewingReturn ? "Confirm rental return" :
    activateRental ? "Rental handover photos" : resuming ? "Resume inspection" : name;
  const confirmationsComplete = confirmedIds.length === requiredDeposits.length;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit || save.isPending) return;
    if (mode === "return" && !reviewingReturn) {
      setReviewingReturn(true);
      return;
    }
    if (mode !== "return" || confirmationsComplete) save.mutate();
  };
  const update = (key: string, patch: Partial<Row>) => {
    setRows((current) => ({...current, [key]: {...(current[key] ?? emptyRow), ...patch}}));
    if ("outcome" in patch || "fee" in patch) setConfirmedDeposits({});
  };

  const accordion = (handover || mode === "return") && units.length > 1;
  const activeItem = expandedItem === undefined ? units[0]?.key : expandedItem;

  return <Dialog open={open} onOpenChange={(value) => {
    if (save.isPending) return;
    if (value) setExpandedItem(undefined);
    else {
      setReviewingReturn(false);
      setConfirmedDeposits({});
    }
    setOpen(value);
  }}>
    <DialogTrigger asChild>{trigger ?? <Button type="button" variant="outline">{title}</Button>}</DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {reviewingReturn ? "Review the return and confirm what was handed back at the counter."
            : savedRentalHandover ? "Handover photos are recorded. Confirm the pickup to set this rental Active."
            : resuming ? "Continue the saved inspection and finish updating inventory."
            : handover ? "Check each garment’s color, size and item number before taking its photos."
            : exchange?.noReturn ? "The original garments have no recorded handover. This will hold the selected replacement for pickup."
            : exchange ? `Inspect the ${exchange.quantity} garment(s) included in the exchange. Copies with confirmed damage are ineligible.`
            : purchasePolicy ? "Document customer-caused damage and review the locked purchase balance for each affected copy."
            : "Compare each garment with its handover photos before returning stock or recording a fee."}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        {!reviewingReturn && !savedRentalHandover && !resuming && !exchange?.noReturn && units.map(({key, unit, item, row, before}) => {
          const expanded = activeItem === key;
          const panelId = `${cashId}-inspection-${key}`;
          const complete = isComplete(row, Boolean(before));
          const status = handover
            ? (complete ? "Photos attached" : "Awaiting photos")
            : (complete ? "Inspection complete" : "Inspection pending");
          const heading = (
              <span className="flex min-w-0 items-center gap-2">
                {item.quantity > 1 && <span className="shrink-0 text-sm text-muted-foreground">Item #{unit}</span>}
                <span className="truncate" title={item.name}>{item.name}</span>
                <span role="img" aria-label={item.color} title={item.color}
                  className="size-5 shrink-0 rounded-full border border-foreground/30"
                  style={{backgroundColor: getColorValue(item.color)}} />
                <span className="shrink-0"><span className="sr-only">Size </span>{item.size}</span>
              </span>
          );
          return (
          <div key={key} className={accordion ? "min-w-0 rounded-xl border-2 border-border bg-card px-3 py-2 sm:px-4" : undefined}>
          <fieldset disabled={save.isPending} className={accordion ? "min-w-0" : "min-w-0 border-t border-border pt-3"}>
            <legend className={accordion ? "w-full font-medium text-primary" : "max-w-full pr-2 font-medium text-primary"}>
              {accordion ? (
                <button type="button" aria-expanded={expanded} aria-controls={panelId}
                  className="flex w-full items-center justify-between gap-2 py-2 text-left focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => setExpandedItem(expanded ? null : key)}>
                  {heading}
                  <span className="ml-auto shrink-0" title={status}>
                    {complete
                      ? <CircleCheck aria-hidden className="size-5 text-emerald-700 dark:text-emerald-300" />
                      : <Clock aria-hidden className="size-5 text-orange-700 dark:text-orange-300" />}
                    <span className="sr-only">{status}</span>
                  </span>
                  <ChevronDown aria-hidden className={`size-5 shrink-0 motion-safe:transition-transform motion-safe:duration-300 ease-in-out ${expanded ? "rotate-180" : ""}`} />
                </button>
              ) : heading}
            </legend>
            <div id={panelId} inert={accordion && !expanded}
              className={accordion ? `grid motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-300 ease-in-out ${
                expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
              }` : undefined}>
              <div className={accordion ? "min-h-0 overflow-hidden" : undefined}>
                <div className={accordion ? "space-y-3 pb-2" : "space-y-3"}>
            {!handover && <>
              <AdminSelectionCards label="Inspection outcome" value={row.outcome} required={!exchange}
                options={exchange ? [{value: "", label: "Skip this item", icon: SkipForward}, ...inspectionOutcomes.map((option) =>
                  option.value === "damage" ? {...option, label: "Decline damaged copy"} : option)] : inspectionOutcomes}
                onChange={(outcome) => update(key, outcome === "damage" ? {outcome} : {
                  outcome, fee: "", reason: "",
                })} />
              {before && <>
                {before.marks && <p className="text-sm">Existing marks: {before.marks}</p>}
                <DamagePhotoList photos={before.photos} label="Handover photo" />
              </>}
            </>}
            {(handover || row.outcome === "damage") && <div className="grid min-w-0 gap-1">
              {handover ? "Handover photos" : "Photos of the affected area"}
              <FileUpload multiple maxMB={5} disabled={save.isPending} files={row.files}
                label={handover ? "Handover photos" : "Photos of the affected area"}
                onChange={(files) => update(key, {files: [...row.files, ...files]})}
                onRemove={(index) => update(key, {files: row.files.filter((_, i) => i !== index)})} />
            </div>}
            {!handover && row.outcome === "damage" && <>
              <label className="grid gap-1">Affected area <Input required value={row.area} maxLength={160}
                onChange={(event) => update(key, {area: event.target.value})} /></label>
              <label className="grid gap-1">Damage description <Textarea required value={row.description} maxLength={1000}
                onChange={(event) => update(key, {description: event.target.value})} /></label>
              {!purchasePolicy && !declineDamage && <div className="grid gap-1">
                <label htmlFor={`${cashId}-penalty-${key}`}>Damage penalty amount (PHP)</label>
                <Input id={`${cashId}-penalty-${key}`} aria-describedby={before ? undefined : `${cashId}-penalty-help-${key}`}
                  type="number" min="0" step="0.01" placeholder="0.00"
                  disabled={!before}
                  value={row.fee} onChange={(event) => update(key, {fee: event.target.value})} />
                {!before && <p id={`${cashId}-penalty-help-${key}`} className="text-sm text-muted-foreground">
                  A customer penalty requires handover photos for this garment.
                </p>}
              </div>}
              {(purchasePolicy || (!declineDamage && cents(row.fee) > 0)) && <>
                <label className="grid gap-1">{purchasePolicy ? "Reason for the damage decision" : "Reason for the penalty"}
                  <Textarea required value={row.reason} maxLength={1000}
                    onChange={(event) => update(key, {reason: event.target.value})} />
                </label>
              </>}
            </>}
                </div>
              </div>
            </div>
          </fieldset>
          </div>
          );
        })}
        {!resuming && !reviewingReturn && lateReturn && <fieldset className="space-y-3 border-t border-border pt-3">
          <label className="grid gap-1">Late return fee (PHP)
            <Input type="number" min="0" step="0.01" required value={lateFee} onChange={(event) => setLateFee(event.target.value)} />
          </label>
          <label className="grid gap-1">Late fee reason
            <Textarea required maxLength={1000} value={lateFeeReason} onChange={(event) => setLateFeeReason(event.target.value)} />
          </label>
        </fieldset>}
        {reviewingReturn && <div className="space-y-4">
          {!resuming && (penalties.length > 0 || lateReturn) && (
            <section aria-label="Return charges" className="rounded-lg border border-border/50 bg-background p-4 sm:p-5">
              {penalties.length > 0 && (
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border/50 text-muted-foreground">
                    <tr>
                      <th scope="col" className="pb-2 pr-4 font-medium">Item</th>
                      <th scope="col" className="pb-2 text-right font-medium">{purchasePolicy ? "Purchase balance" : "Damage penalty"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {penalties.map(({key, item, unit, row}) => (
                      <tr key={key}>
                        <th scope="row" className="py-3 pr-4 font-normal">
                          <span className="block font-semibold text-primary">{item.name}</span>
                          <span className="block text-muted-foreground">
                            {[item.color, item.size, item.quantity > 1 ? `Item #${unit}` : ""].filter(Boolean).join(" · ")}
                          </span>
                        </th>
                        <td className="whitespace-nowrap py-3 text-right font-semibold tabular-nums text-primary">
                          {formatCurrency((purchasePolicy ? purchaseBalance(item) : cents(row.fee)) / 100)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <dl className={`space-y-2 text-sm text-primary ${penalties.length ? "border-t border-border/50 pt-3" : ""}`}>
                {penalties.length > 0 && <div className="flex items-center justify-between gap-4">
                  <dt>{purchasePolicy ? "Damage purchase subtotal" : "Total damage penalties"}</dt>
                  <dd className="tabular-nums">{formatCurrency(damageTotal / 100)}</dd>
                </div>}
                {lateReturn && <div className="flex items-center justify-between gap-4">
                  <dt>Late return fee</dt><dd className="tabular-nums">{formatCurrency(cents(lateFee) / 100)}</dd>
                </div>}
                {applied > 0 && <div className="flex items-center justify-between gap-4">
                  <dt>Cash deposit applied</dt><dd className="tabular-nums">−{formatCurrency(applied / 100)}</dd>
                </div>}
                <div className="flex items-center justify-between gap-4 font-semibold">
                  <dt>Balance due</dt><dd className="tabular-nums">{formatCurrency(balanceDue / 100)}</dd>
                </div>
              </dl>
            </section>
          )}
          {requiredDeposits.length > 0 && (
            <fieldset className="min-w-0 space-y-3 rounded-lg border border-border/50 px-4 pb-4 pt-2 sm:px-5">
              <legend className="px-1 text-sm font-semibold text-primary">Confirm hand-back</legend>
              {requiredDeposits.map((deposit) => {
                const {id, type, description, cashBack} = deposit;
                const checkboxId = `${cashId}-deposit-${id}`;
                const key = confirmationKey(deposit);
                return (
                  <div key={id} className="flex items-start gap-2 text-sm">
                    <Checkbox id={checkboxId} disabled={save.isPending}
                      checked={confirmedDeposits[id] === key}
                      onCheckedChange={(checked) => setConfirmedDeposits((current) => ({
                        ...current, [id]: checked === true ? key : "",
                      }))} />
                    <label htmlFor={checkboxId}>{type === "Cash"
                      ? `I returned ${formatCurrency(cashBack / 100)} in cash.`
                      : `I returned the customer's ${description || type}.`}</label>
                  </div>
                );
              })}
            </fieldset>
          )}
        </div>}
        {save.isError && <p role="alert" className="text-destructive">{damageError(save.error)}</p>}
        <div className="flex justify-end gap-2">
          {reviewingReturn && <Button type="button" variant="outline" disabled={save.isPending}
            onClick={() => setReviewingReturn(false)}>Back</Button>}
          <Button type="submit" disabled={!canSubmit || save.isPending || (reviewingReturn && !confirmationsComplete)}>
            {save.isPending ? "Saving…" : mode === "return" && !reviewingReturn ? "Review return" : actionLabel}
          </Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

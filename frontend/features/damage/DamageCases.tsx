"use client";

import {useEffect} from "react";
import {buildAdminOrderPath} from "@/lib/reference-path";
import {ChevronDown} from "lucide-react";
import Link from "next/link";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {api} from "@/lib/axios";
import {getColorValue} from "@/features/admin-dashboard/inventory-tab/constants/constants";
import {formatCurrency, formatReadableDateTime} from "@/lib/formatters";
import {damageTotals, damageCasePath, refreshDamage, useOrderDamage, type DamageCase} from "./damageApi";
import {DamageCaseActions, type DamageCaseAction} from "./DamageCaseActions";
import {DamagePhotoList} from "./DamagePhotoList";
import {DamageConditionBadge, DamagePaymentBadge} from "./DamageStatusBadges";

const money = (cents: number) => formatCurrency(cents / 100);

export function OrderDamageCases({orderId, staff = false}: {orderId: string; staff?: boolean}) {
  const query = useOrderDamage(orderId);
  const loaded = Boolean(query.data?.length);
  useEffect(() => {
    if (loaded && window.location.hash === "#damage-payment") {
      document.getElementById("damage-payment")?.scrollIntoView({block: "center"});
    }
  }, [loaded, orderId]);
  if (query.isError) return <p role="alert" className="text-destructive">Unable to load damage cases.</p>;
  if (!query.data?.length) return null;
  const {total, deposit, returned, due} = damageTotals(query.data);
  const paid = total - deposit - due;
  const compact = staff && query.data.length > 1;
  return <section className="space-y-4 rounded-lg border border-border/50 bg-background p-5 md:p-6">
    <h2 className="text-xl font-semibold text-primary md:text-2xl">Garment damage</h2>
    <div className="divide-y divide-border [&>article]:py-4 [&>article:first-child]:pt-0 [&>article:last-child]:pb-0">
      {query.data.map((entry) => <DamageCaseDetails key={entry.id} entry={entry} staff={staff} comparePhotos grouped compact={compact} />)}
    </div>
    {(total > 0 || returned > 0) && <dl id="damage-payment" className="scroll-mt-24 space-y-2 border-t border-border pt-4 text-sm tabular-nums">
      <div className="flex justify-between"><dt>Total penalties</dt><dd>{money(total)}</dd></div>
      {deposit > 0 && <div className="flex justify-between"><dt>Deposit applied</dt><dd>−{money(deposit)}</dd></div>}
      {paid > 0 && <div className="flex justify-between"><dt>Paid</dt><dd>−{money(paid)}</dd></div>}
      {(returned > 0 || due > 0 || paid === 0) && <div className="flex justify-between text-base font-semibold text-primary">
        {returned > 0 && !due ? <><dt>Cash returned</dt><dd>{money(returned)}</dd></>
          : due > 0 ? <><dt>Balance due</dt><dd>{money(due)}</dd></>
          : <dt>No payment required</dt>}
      </div>}
      {due === 0 && <div className="flex justify-between border-t border-border pt-3 text-base font-semibold text-primary">
        <dt>Total balance</dt><dd>{money(due)}</dd>
      </div>}
    </dl>}
    {!staff && due > 0 && <p className="text-sm">Pay the full balance at the counter by cash or PayMongo.</p>}
    {staff && <ManageDamageCases entries={query.data} />}
  </section>;
}

export function ManageDamageCases({entries}: {entries: DamageCase[]}) {
  const client = useQueryClient();
  const order = useOrderDamage(entries.length === 1 && entries[0]?.transactionId ? entries[0].transactionId : "");
  const paymentEntries = entries.length === 1 && entries[0]?.transactionId ? order.data ?? [] : entries;
  const mutation = useMutation({
    mutationFn: async ({entry, action}: {entry: DamageCase; action: DamageCaseAction}) => {
      const path = damageCasePath(entry.id);
      if (action === "checkout") {
        const {data} = await api.post<{url: string}>(`${path}/checkout`, {cents: entry.balanceCents});
        return data.url;
      } else if (action === "retry") {
        await api.post(`${path}/retry`);
      } else if (action === "repaired" || action === "retired") {
        await api.patch(`${path}/condition`, {condition: action});
      } else {
        await api.post(`${path}/counter/${action}`, {cents: entry.balanceCents});
      }
    },
    onSettled: () => refreshDamage(client),
  });
  const handleAction = async (entry: DamageCase, action: DamageCaseAction) => {
    if (action !== "checkout") {
      await mutation.mutateAsync({entry, action});
      return;
    }

    const tab = window.open("about:blank", "_blank");
    if (!tab) throw new Error("Allow pop-ups to open PayMongo, then try again.");
    tab.opener = null;
    try {
      const url = await mutation.mutateAsync({entry, action});
      if (!url?.startsWith("https://checkout.paymongo.com/")) {
        throw new Error("PayMongo checkout is unavailable. Try again.");
      }
      tab.location.replace(url);
    } catch (error) {
      tab.close();
      throw error;
    }
  };

  const inventory = useMutation({
    mutationFn: async (updates: {entry: DamageCase; condition: "repaired" | "retired"}[]) => {
      const failures: string[] = [];
      for (const {entry, condition} of updates) {
        try {
          await api.patch(`${damageCasePath(entry.id)}/condition`, {condition});
        } catch {
          failures.push(entry.referenceID);
        }
      }
      if (failures.length) {
        throw new Error(`Could not confirm updates for ${failures.join(", ")}. Check their current status before retrying.`);
      }
    },
    onSettled: () => refreshDamage(client),
  });

  return <DamageCaseActions entries={entries} paymentEntries={paymentEntries} busy={mutation.isPending || inventory.isPending}
    onAction={handleAction} onInventory={inventory.mutateAsync} />;
}

function DamagePaymentLink({transactionId}: {transactionId: string}) {
  const order = useOrderDamage(transactionId);
  const path = buildAdminOrderPath(order.data?.[0]?.orderReference);
  if (order.isLoading) return null;
  if (!path) return <span role="alert">Unable to load the order reference.</span>;
  return <div><Link href={`${path}#damage-payment`} className="underline">View damage payment breakdown</Link></div>;
}

export function DamageCaseDetails({entry, staff, comparePhotos = false, grouped = false, compact = false}: {
  entry: DamageCase; staff: boolean; comparePhotos?: boolean; grouped?: boolean; compact?: boolean;
}) {
  const bothPhotoSets = entry.beforePhotos.length > 0 && entry.afterPhotos.length > 0;
  const heading = (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="font-semibold text-primary">{entry.outfitName}</h3>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {entry.unit ? <span>Item #{entry.unit}</span> : null}
          <span>{entry.referenceID}</span>
          <span role="img" aria-label={entry.color} title={entry.color}
            className="size-5 shrink-0 rounded-full border border-foreground/30"
            style={{backgroundColor: getColorValue(entry.color)}} />
          <span>{entry.size}</span>
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {staff && <DamageConditionBadge condition={entry.condition} />}
        {!grouped && <DamagePaymentBadge entry={entry} />}
      </div>
    </div>
  );
  const content = <div className="space-y-3">
    <p><strong>{entry.area}</strong> {entry.description}</p>
    {(entry.beforePhotos.length > 0 || entry.afterPhotos.length > 0) && (
      <div className={comparePhotos && bothPhotoSets ? "grid gap-4 lg:grid-cols-2" : "space-y-3"}>
        {entry.beforePhotos.length > 0 && <section className="space-y-2">
          <h4 className="font-medium">Before handover</h4>
          <DamagePhotoList photos={entry.beforePhotos} label="Handover photo" large={comparePhotos} sideBySide={!bothPhotoSets} />
          {entry.existingMarks && <p className="text-sm">Existing marks: {entry.existingMarks}</p>}
        </section>}
        {entry.afterPhotos.length > 0 && <section className="space-y-2">
          <h4 className="font-medium">{entry.source === "inventory" ? "Inspection photos" : "After return"}</h4>
          <DamagePhotoList photos={entry.afterPhotos} label="Damage photo" large={comparePhotos} sideBySide={!bothPhotoSets} />
        </section>}
      </div>
    )}
    {entry.source !== "inventory" && entry.feeCents > 0 && <dl className="grid gap-1 border-t border-border/60 pt-3 text-sm">
      <div><dt className="inline font-medium">Damage penalty </dt><dd className="inline">{money(entry.feeCents)}</dd></div>
      {entry.feeReason && <div className="my-2 min-w-0 rounded-lg bg-muted px-3 py-2 text-sm">
        <dt className="font-semibold text-primary">Reason</dt>
        <dd className="mt-1 whitespace-pre-wrap break-words text-foreground">{entry.feeReason}</dd>
      </div>}
      {!grouped && entry.transactionId && <DamagePaymentLink transactionId={entry.transactionId} />}
    </dl>}
    {staff && <p className="text-sm text-muted-foreground">Filed {formatReadableDateTime(entry.createdAt)}
      {(entry.filedByName || entry.filedBy) && ` by ${entry.filedByName || entry.filedBy}`}</p>}
    {staff && entry.reservationOutcome && <p className="text-sm">
      {entry.reservationOutcome === "substituted" ? "An available copy was set aside for the reservation." :
        "No spare copy was available. Staff must cancel the reservation and enter a reason."}
      {entry.transactionId && <> <Link className="underline" href={`/admin/orders/${entry.transactionId}`}>View reservation</Link></>}
    </p>}
    {staff && !grouped && <ManageDamageCases entries={[entry]} />}
  </div>;

  if (!compact) return <article className="space-y-3">{heading}{content}</article>;

  return <article>
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-sm focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <div className="min-w-0 flex-1">{heading}</div>
        <ChevronDown aria-hidden className="size-5 shrink-0 text-primary motion-safe:transition-transform group-open:rotate-180" />
      </summary>
      <div className="pt-3">{content}</div>
    </details>
  </article>;
}

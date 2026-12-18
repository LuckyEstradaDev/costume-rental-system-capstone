"use client";

import {formatCurrency, formatReadableDateTime} from "@/lib/formatters";
import type {DamageCase, RentalPenalty} from "./damageApi";

const money = (cents: number) => formatCurrency(cents / 100);

export function RentalPenaltyDetails({penalty, entries}: {
  penalty: RentalPenalty;
  entries: DamageCase[];
}) {
  const purchases = entries.filter((entry) => entry.purchasePriceCents != null && !entry.waived);
  const lockedPrice = purchases.reduce((total, entry) => total + (entry.purchasePriceCents ?? 0), 0);
  const rentalCredit = purchases.reduce((total, entry) => total + (entry.rentalCreditCents ?? 0), 0);
  const damageReasons = entries.filter((entry) => entry.feeReason?.trim());
  const lateFeeReason = penalty.lateFeeReason?.trim();
  const hasBreakdown = purchases.length > 0 || penalty.lateFeeCents != null ||
    penalty.depositAppliedCents > 0 || penalty.depositReturnedCents > 0 ||
    Boolean(penalty.paidAt && penalty.totalCents > penalty.depositAppliedCents);

  return <div id="damage-payment" className="scroll-mt-24 space-y-4 border-t border-border pt-4">
    <dl className="space-y-2 text-sm tabular-nums [&>div]:flex [&>div]:justify-between [&>div]:gap-4">
      {purchases.length > 0 && <>
        <div><dt>Locked purchase price</dt><dd>{money(lockedPrice)}</dd></div>
        <div><dt>Rental credit</dt><dd>−{money(rentalCredit)}</dd></div>
      </>}
      {penalty.lateFeeCents != null && <div><dt>Late return fee</dt><dd>{money(penalty.lateFeeCents)}</dd></div>}
      {penalty.depositAppliedCents > 0 && <div><dt>Deposit applied to purchase</dt><dd>−{money(penalty.depositAppliedCents)}</dd></div>}
      {penalty.depositReturnedCents > 0 && <div><dt>Cash deposit returned</dt><dd>{money(penalty.depositReturnedCents)}</dd></div>}
      {penalty.paidAt && penalty.totalCents > penalty.depositAppliedCents &&
        <div><dt>Paid at counter or online</dt><dd>{money(penalty.totalCents - penalty.depositAppliedCents)}</dd></div>}
      <div className={hasBreakdown ? "border-t border-border pt-2 font-semibold" : "font-semibold"}>
        <dt>Balance due</dt><dd>{money(penalty.dueCents)}</dd>
      </div>
    </dl>
    {damageReasons.length > 0 && (
      <dl className="min-w-0 space-y-3 rounded-lg bg-muted px-3 py-2 text-sm">
        <dt className="font-semibold text-primary">Damage penalty reason{damageReasons.length > 1 ? "s" : ""}</dt>
        {damageReasons.map((entry) => (
          <dd key={entry.id} className="whitespace-pre-wrap wrap-break-word">
            {damageReasons.length > 1 && <span className="font-medium">{entry.outfitName} ({entry.referenceID}) · </span>}
            {entry.feeReason}
          </dd>
        ))}
      </dl>
    )}
    {lateFeeReason && (
      <dl className="min-w-0 rounded-lg bg-muted px-3 py-2 text-sm">
        <dt className="font-semibold text-primary">Late fee reason</dt>
        <dd className="mt-1 whitespace-pre-wrap wrap-break-word">{lateFeeReason}</dd>
      </dl>
    )}
    {purchases.length > 0 && penalty.dueCents > 0 &&
      <p className="text-sm">Outfits are held until the damage purchase and any late fee are paid in full.</p>}
    {penalty.handedOverAt && <p className="text-sm">Handed over {formatReadableDateTime(penalty.handedOverAt)}</p>}
  </div>;
}

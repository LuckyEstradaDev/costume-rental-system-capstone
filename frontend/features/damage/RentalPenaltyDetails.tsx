"use client";

import {useMutation, useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {api} from "@/lib/axios";
import {formatCurrency, formatReadableDateTime} from "@/lib/formatters";
import {damageError, damageOrderPath, refreshDamage, type DamageCase, type RentalPenalty} from "./damageApi";

const money = (cents: number) => formatCurrency(cents / 100);

export function RentalPenaltyDetails({orderId, penalty, entries, staff}: {
  orderId: string;
  penalty: RentalPenalty;
  entries: DamageCase[];
  staff: boolean;
}) {
  const client = useQueryClient();
  const handover = useMutation({
    mutationFn: () => api.post(`${damageOrderPath(orderId)}/penalty/handover`),
    onSettled: () => refreshDamage(client),
  });
  const purchases = entries.filter((entry) => entry.purchasePriceCents != null && !entry.waived);
  const lockedPrice = purchases.reduce((total, entry) => total + (entry.purchasePriceCents ?? 0), 0);
  const rentalCredit = purchases.reduce((total, entry) => total + (entry.rentalCreditCents ?? 0), 0);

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
      <div className="font-semibold"><dt>Balance due</dt><dd>{money(penalty.dueCents)}</dd></div>
    </dl>
    {penalty.lateFeeReason && <p className="text-sm">Late fee reason: {penalty.lateFeeReason}</p>}
    {purchases.length > 0 && penalty.dueCents > 0 &&
      <p className="text-sm">Outfits are held until the damage purchase and any late fee are paid in full.</p>}
    {purchases.some((entry) => entry.condition === "purchased") && <div className="space-y-2 text-sm">
      {penalty.handedOverAt ? <p>Handed over {formatReadableDateTime(penalty.handedOverAt)}</p>
        : staff && <p><Button type="button" variant="outline" loading={handover.isPending}
          onClick={() => handover.mutate()}>Confirm outfits handed to customer</Button></p>}
      {handover.isError && <p role="alert" className="text-destructive">{damageError(handover.error)}</p>}
    </div>}
  </div>;
}

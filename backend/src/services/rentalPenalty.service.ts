import type {Types} from "mongoose";
import * as repo from "../repositories/DamageRepository.js";
import {HTTPError} from "../utils/HttpError.js";

export const getPurchaseCases = (penalty: repo.DamageCase) => repo.getDamageCases({
  operationId: penalty.operationId, source: "rental-return", purchasePriceCents: {$ne: null},
});

export async function finalizeRentalPenalty(id: Types.ObjectId) {
  let penalty = await repo.getRentalPenalty(id);
  const details = penalty?.rentalPenalty;
  if (!penalty || !details) return penalty;
  if (details.finalizedAt) {
    if (details.saleReference && details.handedOverAt) {
      await repo.markDamagePurchaseReceived(details.saleReference, id, details.handedOverAt);
    }
    return penalty;
  }
  const rent = await repo.getDamageRent(String(id));
  if (rent?.status !== "returned") return penalty;
  const purchases = (await getPurchaseCases(penalty)).filter((entry) => !details.waivedUnits.includes(entry.unitKey));

  if (!penalty.settlement?.paidAt && purchases.length && penalty.feeCents === penalty.depositAppliedCents) {
    penalty = await repo.changeDamageCase({
      _id: penalty._id, "settlement.paidAt": null, "rentalPenalty.revision": details.revision,
    }, {$set: {settlement: {method: "credits", cents: 0, paidAt: new Date()}}}) ?? await repo.getRentalPenalty(id);
  }
  const paidAt = penalty?.settlement?.paidAt;
  const method = penalty?.settlement?.method;
  if (!penalty || !paidAt || !method) return penalty;
  if (details.revision !== penalty.rentalPenalty?.revision) return finalizeRentalPenalty(id);

  const purchaseBalanceCents = purchases.reduce((total, entry) => total + entry.feeCents, 0);
  await repo.recordRentalPenaltyPayments(rent, purchaseBalanceCents, {method, paidAt, lateFeeCents: details.lateFeeCents ?? 0});
  for (const entry of purchases) {
    await repo.changeDamageCase({_id: entry._id, condition: "held"}, {
      $set: {condition: "purchased", resolvedAt: paidAt, settlement: {method, cents: 0, paidAt}},
    });
  }
  return await repo.changeDamageCase({_id: penalty._id}, {$set: {
    "rentalPenalty.finalizedAt": new Date(),
  }}) ?? penalty;
}

export async function syncRentalCaseDecisions(penalty: repo.DamageCase) {
  const details = penalty.rentalPenalty;
  if (!details?.revision) return;
  await repo.saveRentalCaseDecisions(penalty.operationId, details.revision, details.waivedUnits);
}

export async function syncRentalDeposit(penalty: repo.DamageCase) {
  const returned = penalty.depositReturnedCents;
  const applied = penalty.depositAppliedCents;
  if (!penalty.transactionId || !returned) return;
  await repo.changeDamageTransaction("rent", {
    _id: penalty.transactionId, returnInspectionId: penalty.operationId,
    "damageDepositSettlement.returnedCents": {$lt: returned},
  }, {$set: {
    "damageDepositSettlement.returnedCents": returned,
    "securityDeposit.appliedAmount": applied / 100,
    "securityDeposit.returnedAmount": returned / 100,
    "securityDeposit.amount": returned / 100,
    "securityDeposit.status": applied ? "Applied" : "Returned",
    "securityDeposit.dateReturned": new Date(),
  }});
}

export async function recordPenaltyHandover(id: Types.ObjectId, staff: string) {
  const penalty = await finalizeRentalPenalty(id);
  if (!penalty?.rentalPenalty?.finalizedAt || !penalty.settlement?.paidAt ||
    !(await getPurchaseCases(penalty)).some((entry) => entry.condition === "purchased")) {
    throw new HTTPError("Settle the damage purchase and late fee before handing over the outfits.", 409);
  }
  if (penalty.rentalPenalty.handedOverAt) return;
  const handedOverAt = new Date();
  const recorded = await repo.changeDamageCase({_id: penalty._id, "rentalPenalty.handedOverAt": null}, {$set: {
    "rentalPenalty.handedOverAt": handedOverAt, "rentalPenalty.handedOverBy": staff,
  }});
  if (recorded && penalty.rentalPenalty.saleReference) {
    await repo.markDamagePurchaseReceived(penalty.rentalPenalty.saleReference, id, handedOverAt);
  }
}

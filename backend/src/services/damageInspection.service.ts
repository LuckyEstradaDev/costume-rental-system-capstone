import {depositsInCustody} from "../utils/rentalDeposits.js";
import {isObjectIdOrHexString} from "mongoose";
import type {Types} from "mongoose";
import type {InspectedUnit} from "../models/DamageOperationModel.js";
import type {DamageSource} from "../models/DamageModel.js";
import type {Snapshot} from "../interfaces/ISnapshot.js";
import {exchangeReference} from "../utils/exchangeReference.js";
import {assignExchangeUnits, splitExchangeUnits} from "../utils/exchangeUnits.js";
import {HTTPError} from "../utils/HttpError.js";
import * as repo from "../repositories/DamageRepository.js";
import {exchangeRepo} from "../repositories/ExchangeRepository.js";
import {finalizeRentalPenalty} from "./rentalPenalty.service.js";

type DamageTransaction = NonNullable<Awaited<ReturnType<typeof repo.getDamageTransaction>>>;
type Unit = {itemIndex: number; unit: number};
type Input = Record<string, unknown>;

export function inputObject(value: unknown): Input {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HTTPError("Invalid inspection data.", 400);
  }
  return Object.fromEntries(Object.entries(value));
}

export function requiredText(value: unknown, label: string, max = 1000) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new HTTPError(`Enter ${label} (up to ${max} characters).`, 400);
  }
  return value.trim();
}

export function moneyCents(value: unknown, label: string) {
  if (typeof value !== "number" || value < 0 || !Number.isSafeInteger(value)) {
    throw new HTTPError(`Enter a valid ${label} with up to two decimal places.`, 400);
  }
  return value;
}

const unitKey = ({itemIndex, unit}: Unit) => `${itemIndex}:${unit}`;

function readUnit(value: Input, items: {quantity: number}[]): Unit {
  const {itemIndex, unit} = value;
  if (typeof itemIndex !== "number" || !Number.isSafeInteger(itemIndex) || itemIndex < 0 ||
      typeof unit !== "number" || !Number.isSafeInteger(unit) || unit < 1 || unit > (items[itemIndex]?.quantity ?? 0)) {
    throw new HTTPError("Select a valid item number.", 400);
  }
  return {itemIndex, unit};
}

function validateUniqueUnits(units: Unit[], requiredCount: number) {
  if (units.length !== requiredCount || new Set(units.map(unitKey)).size !== requiredCount) {
    throw new HTTPError("Record an inspection for each garment exactly once.", 400);
  }
}

export async function readPhotos(value: unknown, target: Types.ObjectId | undefined, staff: string) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8 ||
      value.some((id) => typeof id !== "string" || !isObjectIdOrHexString(id)) ||
      new Set(value).size !== value.length) {
    throw new HTTPError("Attach one to eight inspection photos.", 400);
  }
  const ids: string[] = value;
  if (await repo.countDamagePhotos(ids, target, staff) !== ids.length) {
    throw new HTTPError("One or more photos are unavailable for this inspection.", 400);
  }
  return ids;
}

const outfitQuantity = (items: {quantity: number}[]) =>
  items.reduce((total, item) => total + item.quantity, 0);

function isLate(rent: {status: string; duedate?: Date | null}) {
  return rent.duedate ? rent.duedate.getTime() < Date.now() : rent.status === "overdue";
}

export async function getInspectionContext(id: string) {
  const transaction = await repo.getDamageTransaction(id);
  if (!transaction) throw new HTTPError("Order not found.", 404);
  const photographedReplacements = transaction.type === "purchase"
    ? await repo.getPhotographedReplacements(transaction._id) : [];
  const exchangeUnits = transaction.type === "purchase" ? assignExchangeUnits(transaction.items, transaction.exchanges) : [];
  const rent = transaction.type === "rent" ? transaction : null;
  const operation = rent && (rent.status === "active" || rent.status === "overdue")
    ? await savedReturnOperation(rent) : null;
  const deposits = rent ? inspectionDeposits(rent) : [];
  return {
    evidence: transaction.handoverInspection?.evidence ?? [],
    reservationDamage: transaction.reservationDamage ?? [],
    cancellationReason: transaction.cancellationReason,
    returnPending: Boolean(operation),
    photographedReplacements: photographedReplacements.map(({exchangeId}) => String(exchangeId)),
    exchangeUnits: transaction.type === "purchase" ? Object.fromEntries(
      transaction.exchanges.map((entry, index) => [String(entry._id), exchangeUnits[index] ?? []]),
    ) : {},
    cashDepositCents: deposits.reduce((total, deposit) => total + deposit.cashCents, 0),
    ...(rent ? {
      depositRevision: rent.depositRevision ?? null,
      returnDeposits: deposits.map(({id, type, description, cashCents, originalCents}) =>
        ({id, type, description, cashCents, originalCents})),
      needsLegacyIdConfirmation: Boolean(operation && !operation.depositReturnsConfirmed),
    } : {}),
    depositSettlement: "damageDepositSettlement" in transaction ? transaction.damageDepositSettlement : undefined,
    rentalPenaltyPolicy: transaction.type === "rent" && transaction.rentalPenaltyPolicy === true,
    lateReturn: transaction.type === "rent" && Boolean(transaction.rentalPenaltyPolicy) && isLate(transaction),
    exchangeRejectsDamage: transaction.type === "purchase",
  };
}

function inspectionDeposits(rent: Parameters<typeof depositsInCustody>[0]) {
  return depositsInCustody(rent).map(({id, path, deposit}) => ({
    id, path, deposit, type: deposit.type, description: deposit.IDType,
    cashCents: deposit.type === "Cash"
      ? moneyCents(Math.round((deposit.amount ?? 0) * 100), "cash deposit") : 0,
    originalCents: deposit.type === "Cash"
      ? moneyCents(Math.round((deposit.originalAmount ?? deposit.amount ?? 0) * 100), "original deposit") : 0,
  }));
}

function returnOperationKey(rent: {_id: Types.ObjectId; depositRevision?: string | null}) {
  return `return:${rent._id}:${rent.depositRevision ?? "initial"}`;
}

async function savedReturnOperation(rent: {_id: Types.ObjectId; depositRevision?: string | null}) {
  const current = await repo.getDamageOperation(returnOperationKey(rent));
  if (current || rent.depositRevision) return current;
  return repo.getDamageOperation(`return:${rent._id}`);
}

function allocateDepositReturns(deposits: ReturnType<typeof inspectionDeposits>, appliedCents: number) {
  return deposits.map((deposit) => {
    const deducted = Math.min(deposit.cashCents, appliedCents);
    appliedCents -= deducted;
    return {...deposit, deducted, cashBack: deposit.cashCents - deducted};
  });
}

function confirmReturns(input: Input, required: string[], allowLegacyCash = false) {
  if (allowLegacyCash && required.length === 1 && required[0] === "primary" &&
      input.confirmDepositReturned === true && input.confirmedDepositIds === undefined) return;
  const confirmed = input.confirmedDepositIds ?? [];
  if (!Array.isArray(confirmed) || confirmed.length !== required.length ||
      new Set(confirmed).size !== confirmed.length || required.some((id) => !confirmed.includes(id))) {
    throw new HTTPError("Confirm that every listed cash amount and customer ID was returned.", 400);
  }
}

async function recordHandoverEvidence(
  target: Types.ObjectId, items: {quantity: number}[], staff: string, raw: unknown,
) {
  const {units} = inputObject(raw);
  if (!Array.isArray(units) || units.length !== outfitQuantity(items)) {
    throw new HTTPError("Photograph each garment before handover.", 400);
  }

  const evidence = await Promise.all(units.map(async (rawUnit) => {
    const row = inputObject(rawUnit);
    return {
      ...readUnit(row, items),
      photos: await readPhotos(row.photos, target, staff),
      marks: typeof row.marks === "string" && row.marks.trim() ? requiredText(row.marks, "existing marks") : "",
    };
  }));
  validateUniqueUnits(evidence, outfitQuantity(items));
  return {evidence, staff, recordedAt: new Date()};
}

export async function recordHandoverInspection(id: string, staff: string, raw: unknown) {
  const transaction = await repo.getDamageTransaction(id);
  if (!transaction) throw new HTTPError("Order not found.", 404);
  const handover = await recordHandoverEvidence(transaction._id, transaction.items, staff, raw);
  const update = await repo.changeDamageTransaction(
    transaction.type, {_id: transaction._id, status: "ready", "reservationDamage.0": {$exists: false}},
    {$set: {handoverInspection: handover}},
  );
  if (!update.matchedCount) throw new HTTPError("Inspect garments when the order is ready for pickup.", 409);
  return {evidence: handover.evidence};
}

export async function recordReplacementHandover(id: string, exchangeId: string, staff: string, raw: unknown) {
  const order = await repo.getDamagePurchase(id);
  const entry = order?.exchanges.id(exchangeId);
  if (!order || !entry || entry.status !== "held") throw new HTTPError("Set aside the replacement first.", 409);
  const operation = await repo.getDamageOperation(`exchange:${entry._id}`);
  if (operation?.replacementHandover) return;
  const handover = await recordHandoverEvidence(order._id, [entry.replacement], staff, raw);
  const result = await repo.saveReplacementHandover(entry._id, order._id, handover);
  if (!result.matchedCount && !(await repo.getDamageOperation(`exchange:${entry._id}`))?.replacementHandover) {
    throw new HTTPError("The replacement hold is still processing. Retry the inspection.", 409);
  }
}

async function inspectUnits(transaction: DamageTransaction, raw: unknown, staff: string, expectedCount: number,
  policy: "legacy" | "rental-purchase" | "decline-exchange" = "legacy",
) {
  if (!Array.isArray(raw) || raw.length !== expectedCount) {
    throw new HTTPError("Inspect every garment included in this return or exchange.", 400);
  }

  const tagged = new Set(transaction.handoverInspection?.evidence.map(unitKey));
  const units: InspectedUnit[] = await Promise.all(raw.map(async (rawUnit) => {
    const row = inputObject(rawUnit);
    const unit = readUnit(row, transaction.items);
    if (row.damaged !== true && row.damaged !== false) {
      throw new HTTPError("Choose an inspection outcome for each garment.", 400);
    }

    if (!row.damaged) return {...unit, photos: [], feeCents: 0, depositAppliedCents: 0};
    const item = transaction.items[unit.itemIndex];
    const prices = policy === "rental-purchase" ? {
      purchasePriceCents: moneyCents(item?.damagePurchasePriceCents, "locked purchase price"),
      rentalCreditCents: moneyCents(item?.damageRentalCreditCents, "locked rental credit"),
    } : undefined;
    const feeCents = prices ? Math.max(0, prices.purchasePriceCents - prices.rentalCreditCents)
      : policy === "legacy" ? moneyCents(row.feeCents ?? 0, "damage fee") : 0;
    if (policy === "legacy" && feeCents > 0 && !tagged.has(unitKey(unit))) {
      throw new HTTPError("A damage fee requires handover evidence for this garment.", 409);
    }
    return {
      ...unit,
      photos: await readPhotos(row.photos, transaction._id, staff),
      area: requiredText(row.area, "the affected area", 160),
      description: requiredText(row.description, "a damage description"),
      ...(prices || feeCents > 0 ? {feeReason: requiredText(row.feeReason, "the reason for the damage decision")} : {}),
      ...(prices ? {...prices, rentalCreditCents: Math.min(prices.rentalCreditCents, prices.purchasePriceCents)} : {}),
      feeCents,
      depositAppliedCents: 0,
    };
  }));
  validateUniqueUnits(units, expectedCount);
  return units;
}

async function applyInspection(
  transaction: DamageTransaction,
  operation: repo.DamageOperation,
  source: DamageSource,
) {
  const units = operation.units ?? [];
  const cases: repo.DamageCase[] = [];
  const deposit = (operation.cashDepositCents ?? 0) - (operation.returnedCents ?? 0);
  const fees = units.reduce((sum, unit) => sum + unit.feeCents, 0);
  const combined = units.filter((unit) => unit.feeCents > 0).length > 1;
  const rentalPurchase = transaction.type === "rent" && transaction.rentalPenaltyPolicy;
  for (const unit of units) {
    if (!unit.area || !unit.description) continue;
    const item = transaction.items[unit.itemIndex];
    if (!item) throw new HTTPError("The inspected garment is unavailable.", 409);
    const before = transaction.handoverInspection?.evidence.find((entry) => unitKey(entry) === unitKey(unit));
    cases.push(await repo.createDamageCase({
      source,
      operationId: operation._id,
      unitKey: unitKey(unit),
      transactionId: transaction._id,
      ...(operation.exchangeId ? {exchangeId: operation.exchangeId} : {}),
      customerId: transaction.userID,
      outfitId: item.outfitId,
      variantId: item.variantId,
      outfitName: item.name,
      color: item.color,
      size: item.size,
      unit: unit.unit,
      itemIndex: unit.itemIndex,
      area: unit.area,
      description: unit.description,
      beforePhotos: before?.photos ?? [],
      ...(before?.marks ? {existingMarks: before.marks} : {}),
      afterPhotos: unit.photos,
      filedBy: operation.filedBy,
      ...(unit.feeReason ? {feeReason: unit.feeReason} : {}),
      feeCents: unit.feeCents,
      ...(unit.purchasePriceCents != null ? {purchasePriceCents: unit.purchasePriceCents, rentalCreditCents: unit.rentalCreditCents ?? 0} : {}),
      depositAppliedCents: !rentalPurchase && !combined && unit.feeCents > 0 ? deposit : 0,
      ...(!rentalPurchase && combined && unit.feeCents > 0 ? {
        inspectionBalanceCents: Math.max(0, fees - deposit),
        inspectionDepositCents: deposit,
      } : {}),
      depositReturnedCents: !rentalPurchase && cases.length === 0 ? operation.returnedCents ?? 0 : 0,
    }));
  }

  const stockRestored = await applyInspectionStock(operation);
  for (const entry of cases) {
    await repo.changeDamageCase({_id: entry._id, condition: "processing"}, {$set: {condition: "held"}});
  }
  return stockRestored;
}

async function applyInspectionStock(operation: repo.DamageOperation) {
  let stockRestored = false;
  for (const [index, movement] of (operation.stock ?? []).entries()) {
    const result = await repo.restoreInspectedStock(movement, `${operation._id}:${index}`);
    if (result === "unavailable") {
      throw new HTTPError("Inventory changed. Restore the selected variant or replacement stock and retry this inspection.", 409);
    }
    if (result === "moved" && movement.delta > 0) stockRestored = true;
  }

  return stockRestored;
}

function stockChange(item: Pick<Snapshot, "outfitId" | "variantId" | "size">, delta: number) {
  return {outfitId: item.outfitId, variantId: item.variantId, size: item.size, delta};
}

function returnStock(items: Snapshot[], units: InspectedUnit[]) {
  return items.flatMap((item, itemIndex) => {
    const passed = units.filter((unit) => unit.itemIndex === itemIndex && !unit.area).length;
    return passed > 0 ? [stockChange(item, passed)] : [];
  });
}

export async function inspectRentalReturn(id: string, staff: string, raw: unknown) {
  const rent = await repo.getDamageRent(id);
  if (!rent) throw new HTTPError("Rental not found.", 404);
  const key = returnOperationKey(rent);
  if (rent.status === "returned") {
    if (rent.returnInspectionId) await repo.finishDamageOperation(rent.returnInspectionId);
    if (rent.rentalPenaltyPolicy) await finalizeRentalPenalty(rent._id);
    throw new HTTPError("This rental has already been returned.", 409);
  }
  if (rent.status !== "active" && rent.status !== "overdue") {
    throw new HTTPError("Only active or overdue rentals can be returned.", 409);
  }

  const deposits = inspectionDeposits(rent);
  const cashDepositCents = moneyCents(deposits.reduce((total, deposit) => total + deposit.cashCents, 0), "total deposit");
  let operation = await savedReturnOperation(rent);

  if (!operation) {
    const input = inputObject(raw);
    const units = await inspectUnits(rent, input.units, staff, outfitQuantity(rent.items),
      rent.rentalPenaltyPolicy ? "rental-purchase" : "legacy");
    const lateFee = rent.rentalPenaltyPolicy && isLate(rent) ? {
      lateFeeCents: moneyCents(input.lateFeeCents, "late fee"),
      lateFeeReason: requiredText(input.lateFeeReason, "the late fee reason"),
    } : {};
    if (rent.rentalPenaltyPolicy && !("lateFeeCents" in lateFee) && input.lateFeeCents !== undefined) {
      throw new HTTPError("A late fee applies only after the agreed return time.", 409);
    }
    const legacyCashRequest = !rent.depositRevision && deposits.length === 1 &&
      deposits[0]?.type === "Cash" &&
      (input.expectedDepositCents === undefined || input.expectedDepositCents === cashDepositCents);
    if ((deposits.length > 0 && input.depositRevision !== (rent.depositRevision ?? null) && !legacyCashRequest) ||
        (input.expectedDepositCents !== undefined && input.expectedDepositCents !== cashDepositCents)) {
      throw new HTTPError("The deposit changed. Refresh and review the breakdown before returning the rental.", 409);
    }
    const totalFees = moneyCents(units.reduce((sum, unit) => sum + unit.feeCents, 0), "total damage fee");
    const applied = Math.min(totalFees, cashDepositCents);
    const required = allocateDepositReturns(deposits, applied)
      .filter(({type, cashBack}) => type !== "Cash" || cashBack > 0).map(({id}) => id);
    confirmReturns(input, required, legacyCashRequest);
    operation = await repo.startDamageOperation(key, {
      kind: "return", target: rent._id, filedBy: staff, units, cashDepositCents,
      returnedCents: cashDepositCents - applied, depositReturnsConfirmed: true,
      stock: returnStock(rent.items, units), ...lateFee,
    });
  }

  if (operation.cashDepositCents !== cashDepositCents) {
    throw new HTTPError("The recorded cash deposit changed during inspection.", 409);
  }
  if (!operation.depositReturnsConfirmed) {
    const ids = deposits.filter(({type}) => type !== "Cash").map(({id}) => id);
    if (ids.length) confirmReturns(inputObject(raw), ids);
  }

  const claim = await repo.changeDamageTransaction("rent", {
    _id: rent._id, status: {$in: ["active", "overdue"]},
    depositRevision: rent.depositRevision ?? null,
    $or: [{returnInspectionId: null}, {returnInspectionId: operation._id}],
  }, {$set: {returnInspectionId: operation._id}});
  if (!claim.matchedCount) {
    throw new HTTPError("The rental changed. Refresh before retrying the return.", 409);
  }

  await applyInspection(rent, operation, "rental-return");
  if (rent.rentalPenaltyPolicy && (operation.units?.some((unit) => unit.area) || operation.lateFeeCents != null)) {
    const item = rent.items[0];
    if (!item) throw new HTTPError("The original rental items are unavailable.", 409);
    const lateFeeCents = operation.lateFeeCents ?? 0;
    const penalty = await repo.createDamageCase({
      source: "rental-penalty", operationId: operation._id, unitKey: "payment", transactionId: rent._id,
      customerId: rent.userID, outfitId: item.outfitId, variantId: item.variantId,
      outfitName: item.name, color: item.color, size: item.size, area: "Rental return", description: "Rental penalties",
      filedBy: operation.filedBy, condition: "held",
      feeCents: lateFeeCents + (operation.units ?? []).reduce((sum, unit) => sum + unit.feeCents, 0),
      depositAppliedCents: (operation.cashDepositCents ?? 0) - (operation.returnedCents ?? 0),
      depositReturnedCents: operation.returnedCents ?? 0,
      rentalPenalty: {lateFeeCents, ...(operation.lateFeeReason ? {lateFeeReason: operation.lateFeeReason} : {})},
    });
    if (!penalty.rentalPenalty) throw new HTTPError("The rental penalties are unavailable.", 409);
  }
  const returnedCents = operation.returnedCents ?? 0;
  const recordedAt = new Date();
  const depositUpdates: Record<string, unknown> = {};
  for (const {path, deposit, deducted, cashBack, originalCents} of allocateDepositReturns(deposits, cashDepositCents - returnedCents)) {
    const handedBack = deposit.type !== "Cash" || cashBack > 0;
    depositUpdates[`${path}.status`] = handedBack || !originalCents ? "Returned" : "Applied";
    if (handedBack) depositUpdates[`${path}.dateReturned`] = recordedAt;
    if (deposit.type === "Cash") {
      depositUpdates[`${path}.originalAmount`] = originalCents / 100;
      depositUpdates[`${path}.appliedAmount`] = (deposit.appliedAmount ?? 0) + deducted / 100;
      depositUpdates[`${path}.returnedAmount`] = cashBack / 100;
      depositUpdates[`${path}.amount`] = 0;
    }
  }

  const modified = await repo.changeDamageTransaction(
    "rent", {_id: rent._id, returnInspectionId: operation._id, status: {$in: ["active", "overdue"]}},
    {$set: {
      status: "returned", returnTime: recordedAt, ...depositUpdates,
      ...(cashDepositCents > 0 ? {
        damageDepositSettlement: {inspectionId: operation._id, cashDepositCents, returnedCents, staff: operation.filedBy, recordedAt},
      } : {}),
    }},
  );
  if (!modified.modifiedCount) throw new HTTPError("This rental has already been returned.", 409);
  await repo.finishDamageOperation(operation._id);
  if (rent.rentalPenaltyPolicy) await finalizeRentalPenalty(rent._id);
  await repo.notifyRentalReturned(String(rent.userID), rent.referenceID, String(rent._id));
}

export async function inspectPurchaseExchange(id: string, exchangeId: string, staff: string, raw: unknown) {
  const order = await repo.getDamagePurchase(id);
  const entry = order?.exchanges.id(exchangeId);
  if (!order || !entry) throw new HTTPError("Exchange not found.", 404);
  const key = `exchange:${entry._id}`;
  let operation = await repo.getDamageOperation(key);
  if (operation && entry.inspectionId?.equals(operation._id) && ["held", "exchanged", "declined"].includes(entry.status)) {
    await repo.finishDamageOperation(operation._id);
    return;
  }
  if (!["received", "cancelled"].includes(order.status) || entry.status !== "requested") {
    throw new HTTPError("Only a pending exchange can be inspected.", 409);
  }

  const payment = await exchangeRepo.payment(order._id, order.paymentID);
  if (payment?.status !== "paid") throw new HTTPError("Only fully paid purchases qualify for an exchange.", 409);
  const original = order.items[entry.itemIndex];
  if (!original) throw new HTTPError("Original garment is unavailable.", 409);
  const neverLeftShop = order.status === "cancelled" && !order.receivedAt && order.cancelledFrom !== "received";
  const entryIndex = order.exchanges.findIndex((exchange) => exchange._id.equals(entry._id));
  const assignedUnits = assignExchangeUnits(order.items, order.exchanges)[entryIndex] ?? [];
  if (!operation) {
    if (Date.now() - entry.requestedAt.getTime() >= 24 * 60 * 60 * 1000) {
      throw new HTTPError("The exchange request has expired.", 409);
    }
    let units: InspectedUnit[] = [];
    if (!neverLeftShop) {
      const selected = inputObject(raw).units;
      if (!Array.isArray(selected) || !selected.length || selected.length > entry.replacement.quantity ||
          assignedUnits.length !== entry.replacement.quantity) {
        throw new HTTPError("Choose garments included in this exchange request.", 400);
      }
      units = await inspectUnits(order, selected, staff, selected.length, "decline-exchange");
      if (units.some((unit) => unit.itemIndex !== entry.itemIndex || !assignedUnits.includes(unit.unit))) {
        throw new HTTPError("Inspect only the garments included in this exchange request.", 400);
      }
    }
    const replacement = entry.replacement;
    const damaged = units.filter((unit) => unit.area).length;
    const eligibleQuantity = (neverLeftShop ? replacement.quantity : units.length) - damaged;
    const current = await repo.readOutfitForDamage(replacement.outfitId);
    const currentSize = current?.variants.id(replacement.variantId)?.sizes.find((size) => size.size === replacement.size);
    if (eligibleQuantity > 0 && (!current || !currentSize || currentSize.stock < eligibleQuantity ||
        current.category.trim().toLowerCase() !== original.category.trim().toLowerCase() ||
        current.price == null || Math.round(current.price * 100) !== Math.round(replacement.price * 100))) {
      throw new HTTPError("The selected replacement is no longer available at the requested price.", 409);
    }
    const restocked = neverLeftShop
      ? (order.exchangeOriginalStockHeld ? replacement.quantity : 0)
      : units.filter((unit) => !unit.area).length;
    operation = await repo.startDamageOperation(key, {
      kind: "exchange", target: order._id, exchangeId: entry._id, filedBy: staff, units, rejectDamagedExchange: true,
      stock: [...(eligibleQuantity ? [stockChange(replacement, -eligibleQuantity)] : []),
        ...(restocked ? [stockChange(original, restocked)] : [])],
    });
  }

  const unitNumbers = neverLeftShop ? assignedUnits : (operation.units ?? []).map((unit) => unit.unit);
  if (!neverLeftShop && !entry.inspectionId) {
    const submitted = inputObject(raw).units;
    const submittedUnits = Array.isArray(submitted) ? submitted.map((rawUnit) => readUnit(inputObject(rawUnit), order.items)) : [];
    if (submittedUnits.length !== unitNumbers.length ||
        new Set(submittedUnits.map(({unit}) => unit)).size !== unitNumbers.length ||
        submittedUnits.some(({itemIndex, unit}) => itemIndex !== entry.itemIndex || !unitNumbers.includes(unit))) {
      throw new HTTPError("An inspection was already started for different garments. Retry with those garments.", 409);
    }
  }
  if (!neverLeftShop && unitNumbers.length < entry.replacement.quantity) {
    if (entry.inspectionId || !unitNumbers.length || assignedUnits.length !== entry.replacement.quantity ||
        unitNumbers.some((unit) => !assignedUnits.includes(unit))) {
      throw new HTTPError("The exchange changed. Refresh before retrying the inspection.", 409);
    }
    splitExchangeUnits(order, entry, assignedUnits, unitNumbers);
    entry.inspectionId = operation._id;
    if (!(await exchangeRepo.saveOrder(order, order.status))) {
      throw new HTTPError("The exchange changed. Refresh before retrying the inspection.", 409);
    }
  } else {
    const claim = await repo.changeDamageTransaction("purchase", {
      _id: order._id, status: order.status,
      exchanges: {$elemMatch: {_id: entry._id, status: "requested", "replacement.quantity": entry.replacement.quantity,
        $or: [{inspectionId: null}, {inspectionId: operation._id}]}},
      $nor: [{exchanges: {$elemMatch: {_id: {$ne: entry._id}, itemIndex: entry.itemIndex, originalUnits: {$in: unitNumbers}}}}],
    }, {
      $set: {"exchanges.$[entry].inspectionId": operation._id, "exchanges.$[entry].originalUnits": unitNumbers},
      $inc: {__v: 1},
    }, [{"entry._id": entry._id}]);
    if (!claim.matchedCount) throw new HTTPError("The exchange changed or an item was already inspected.", 409);
  }

  const damagedUnits = operation.rejectDamagedExchange ? (operation.units ?? []).filter((unit) => unit.area) : [];
  const photos = [...new Set(damagedUnits.flatMap((unit) => unit.photos))];
  if (photos.length) await repo.attachDamagePhotos(operation._id, photos);
  const stockRestored = operation.rejectDamagedExchange
    ? await applyInspectionStock(operation)
    : await applyInspection(order, operation, "purchase-exchange");
  const rejected = damagedUnits.length;
  await repo.setPreparedExchange(order._id, entry._id, operation._id, exchangeReference(String(entry._id)), stockRestored,
    rejected ? {
      rejected,
      quantity: entry.replacement.quantity - rejected,
      staff: operation.filedBy,
      reason: damagedUnits.map(({unit, area, description}) => `Copy ${unit} (${area}): ${description}`).join("\n"),
      photos,
    } : undefined);
  await repo.finishDamageOperation(operation._id);
}

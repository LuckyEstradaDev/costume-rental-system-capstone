import {isObjectIdOrHexString, Types} from "mongoose";
import * as repo from "../repositories/DamageRepository.js";
import {HTTPError} from "../utils/HttpError.js";
import {inputObject, readPhotos, requiredText} from "./damageInspection.service.js";

const reservableStatuses = ["pending", "reserved", "ready"];

export async function reportInventoryDamage(staff: string, raw: unknown) {
  const input = inputObject(raw);
  const requestId = requiredText(input.requestId, "a request ID", 36);
  if (!/^[\da-f-]{36}$/i.test(requestId)) throw new HTTPError("Invalid report request ID.", 400);
  const key = `inventory:${staff}:${requestId}`;
  let operation = await repo.getDamageOperation(key);
  if (operation) {
    const [existing] = await repo.getDamageCases({operationId: operation._id});
    if (existing) return applyInventoryDamage(existing);
  }

  const outfit = await repo.readOutfitForDamage(requiredText(input.outfitId, "an outfit", 80));
  const variantId = requiredText(input.variantId, "a color", 24);
  const size = requiredText(input.size, "a size", 80);
  const variant = isObjectIdOrHexString(variantId) ? outfit?.variants.id(variantId) : null;
  if (!outfit?.referenceID || !variant?.sizes.some((entry) => entry.size === size)) {
    throw new HTTPError("Select a valid outfit, color, and size.", 400);
  }

  if (input.copySource !== "available" && input.copySource !== "reserved") {
    throw new HTTPError("Choose whether the copy was available or reserved.", 400);
  }
  if (input.copySource === "available" && !variant.sizes.some((entry) => entry.size === size && entry.stock > 0)) {
    throw new HTTPError("No available copy of this variant can be placed on hold.", 409);
  }
  const reservation = input.copySource === "reserved"
    ? await repo.getDamageTransaction(requiredText(input.reservation, "the reservation reference", 80)) : null;
  if (input.copySource === "reserved" && (!reservation || !reservableStatuses.includes(reservation.status))) {
    throw new HTTPError("Select a reservation that has not been handed over.", 409);
  }
  if (reservation && !await repo.hasReservedStock(reservation._id)) {
    throw new HTTPError("This transaction has no reserved stock.", 409);
  }

  const remaining = reservation ? repo.getUnaffectedReservationItems(reservation.items, reservation.reservationDamage) : [];
  const itemIndex = remaining.find(({item}) =>
    item.outfitId === String(outfit._id) && item.variantId === variantId && item.size === size,
  )?.itemIndex;
  if (reservation && itemIndex === undefined) {
    throw new HTTPError("The reservation has no remaining copy of this outfit variant.", 409);
  }

  const area = requiredText(input.area, "the affected area", 160);
  const description = requiredText(input.description, "a damage description");
  const afterPhotos = await readPhotos(input.photos, undefined, staff);
  operation ??= await repo.startDamageOperation(key, {
    kind: "inventory", target: outfit._id, filedBy: staff,
  });
  const damageCase = await repo.createDamageCase({
    source: "inventory", operationId: operation._id, unitKey: "inventory",
    ...(reservation && itemIndex !== undefined ? {transactionId: reservation._id, itemIndex} : {}),
    outfitId: String(outfit._id), variantId, outfitName: outfit.name, color: variant.color, size,
    area, description, afterPhotos, filedBy: new Types.ObjectId(staff),
    feeCents: 0, depositAppliedCents: 0, depositReturnedCents: 0,
  });
  return applyInventoryDamage(damageCase);
}

async function applyInventoryDamage(damageCase: repo.DamageCase) {
  if (damageCase.condition !== "processing") return damageCase;
  const {_id, itemIndex, transactionId} = damageCase;
  const movement = {
    outfitId: String(damageCase.outfitId), variantId: String(damageCase.variantId),
    size: damageCase.size, delta: -1,
  };
  if (!transactionId) {
    if (await repo.updateDamageStock(movement, `inventory:${_id}`) !== "moved") {
      throw new HTTPError("No available copy of this variant can be placed on hold.", 409);
    }
  }

  let reservationOutcome = damageCase.reservationOutcome;
  if (transactionId && !reservationOutcome) {
    const reservation = await repo.getDamageTransaction(String(transactionId));
    if (!reservation || itemIndex === undefined || itemIndex === null) {
      throw new HTTPError("Reservation is unavailable.", 409);
    }

    const existing = reservation.reservationDamage?.find((entry) => entry.caseId.equals(_id));
    if (!existing) {
      const remaining = repo.getUnaffectedReservationItems(reservation.items, reservation.reservationDamage);
      if (!remaining.some((item) => item.itemIndex === itemIndex)) {
        throw new HTTPError("The reservation has no remaining copies of this item.", 409);
      }
      const claimed = await repo.changeDamageTransaction(reservation.type, {
        _id: transactionId, status: {$in: reservableStatuses}, cancellationReason: null,
        "reservationDamage.state": {$ne: "checking"},
        $expr: {$eq: [{$size: {$ifNull: ["$reservationDamage", []]}}, reservation.reservationDamage?.length ?? 0]},
      }, {
        $push: {reservationDamage: {caseId: _id, itemIndex, state: "checking"}},
      });
      if (!claimed.modifiedCount) {
        throw new HTTPError("The reservation changed. Refresh and retry the damage report.", 409);
      }
    }

    const result = await repo.updateDamageStock(movement, `inventory:${_id}`, true);
    if (result === "unavailable") throw new HTTPError("Inventory changed. Retry the damage report.", 409);
    reservationOutcome = result === "missing" ? "missing" : "substituted";
    await repo.changeDamageCase({_id}, {$set: {reservationOutcome}});
  }

  if (transactionId && reservationOutcome) {
    const reservation = await repo.getDamageTransaction(String(transactionId));
    if (!reservation) throw new HTTPError("Reservation is unavailable.", 409);
    if (reservationOutcome === "missing") {
      await repo.changeDamageTransaction(reservation.type, {_id: transactionId, "reservationDamage.caseId": _id}, {
        $set: {"reservationDamage.$.state": "missing"},
      });
    } else {
      await repo.changeDamageTransaction(reservation.type, {_id: transactionId}, {
        $pull: {reservationDamage: {caseId: _id}},
      });
    }
  }

  await repo.finishDamageOperation(damageCase.operationId);
  return (await repo.changeDamageCase({_id, condition: "processing"}, {$set: {condition: "held"}}))
    ?? (await repo.getDamageCase(String(_id)));
}

export async function retryInventoryDamage(id: string) {
  const damageCase = await repo.getDamageCase(id);
  if (!damageCase || damageCase.source !== "inventory") throw new HTTPError("Inventory damage case not found.", 404);
  return applyInventoryDamage(damageCase);
}

export async function resolveDamage(id: string, staff: string, raw: unknown) {
  const {condition} = inputObject(raw);
  if (condition !== "repaired" && condition !== "retired") throw new HTTPError("Select a valid garment outcome.", 400);
  const damageCase = await repo.getDamageCase(id);
  if (!damageCase) throw new HTTPError("Damage case not found.", 404);
  if (damageCase.condition === condition) return damageCase;
  const {_id} = damageCase;
  if (condition === "retired") {
    const retired = await repo.changeDamageCase({_id, condition: "held"}, {
      $set: {condition, resolvedBy: staff, resolvedAt: new Date()},
    });
    if (!retired) throw new HTTPError("Only a garment on hold can be retired.", 409);
    return retired;
  }

  const claimed = await repo.changeDamageCase({_id, condition: "held"}, {
    $set: {condition: "repairing", resolvedBy: staff},
  });
  if (!claimed && damageCase.condition !== "repairing") {
    throw new HTTPError("Only a garment on hold can be cleared after repair.", 409);
  }
  const result = await repo.updateDamageStock({
    outfitId: String(damageCase.outfitId), variantId: String(damageCase.variantId),
    size: damageCase.size, delta: 1,
  }, `repair:${_id}`);
  if (result !== "moved") throw new HTTPError("Restore the original inventory variant and retry.", 409);
  return (await repo.changeDamageCase({_id, condition: "repairing"}, {
    $set: {condition, resolvedAt: new Date()},
  })) ?? repo.getDamageCase(String(_id));
}

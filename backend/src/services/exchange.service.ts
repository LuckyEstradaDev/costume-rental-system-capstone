import mongoose, {isObjectIdOrHexString} from "mongoose";
import {exchangeRepo} from "../repositories/ExchangeRepository.js";
import {HTTPError} from "../utils/HttpError.js";
import {hasAdminAccessService} from "./user.service.js";
import type {Snapshot} from "../interfaces/ISnapshot.js";
import {exchangeItemKey, exchangeReference} from "../utils/exchangeReference.js";
import {assignExchangeUnits, splitExchangeUnits} from "../utils/exchangeUnits.js";
import {hasUnpaidExchangeDamage} from "./damagePayment.service.js";
import {getDamageOperation} from "../repositories/DamageRepository.js";

const sameCategory = (left: string, right: string) =>
  !!left.trim() && left.trim().toLowerCase() === right.trim().toLowerCase();

const priceCents = (price: number) => Math.round(price * 100);

export const EXCHANGE_REQUEST_WINDOW_MS = 24 * 60 * 60 * 1000;

type ExchangeInput = {
  itemIndex?: unknown;
  outfitId?: unknown;
  variantId?: unknown;
  size?: unknown;
  quantity?: unknown;
  unit?: unknown;
  units?: unknown;
  selections?: unknown;
  replacements?: unknown;
  exchangeIds?: unknown;
  decision?: unknown;
  reason?: unknown;
  collectedDifferenceCents?: unknown;
};

const isExchangeInput = (value: unknown): value is ExchangeInput =>
  typeof value === "object" && value !== null;

type OrderLike = {
  items: {quantity: number}[];
  exchanges: {status: string; replacement: {quantity: number}}[];
  exchangeOriginalStockHeld?: boolean;
  status: string;
};

export const hasPendingExchangeRequests = (order: Pick<OrderLike, "exchanges">) =>
  order.exchanges.some((entry) => entry.status === "requested" || entry.status === "held");

export const allOrderUnitsExchanged = (order: Pick<OrderLike, "items" | "exchanges">) => {
  const total = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const completed = order.exchanges.reduce((count, entry) =>
    count + (entry.status === "exchanged" ? entry.replacement.quantity : 0), 0);
  return total > 0 && completed === total;
};

export const shouldReleaseHeldExchangeStock = (order: OrderLike) =>
  Boolean(order.exchangeOriginalStockHeld) && !hasPendingExchangeRequests(order) && !allOrderUnitsExchanged(order);

export const getUnexchangedHeldItems = (order: {items: {outfitId: string; variantId: string; size: string; quantity: number}[]; exchanges: {itemIndex: number; status: string; damagedQuantity?: number | null; replacement: {quantity: number}}[]}) =>
  order.items.flatMap((item, itemIndex) => {
    const exchanged = order.exchanges.filter((entry) => entry.itemIndex === itemIndex).reduce((sum, entry) =>
      sum + (entry.damagedQuantity ?? 0) + (["exchanged", "held"].includes(entry.status) ? entry.replacement.quantity : 0), 0);
    const quantity = item.quantity - exchanged;
    return quantity > 0 ? [{
      outfitId: item.outfitId,
      variantId: item.variantId,
      size: item.size,
      quantity,
    }] : [];
  });

export const expireStaleExchangeRequests = (order: {exchanges: {status: string; inspectionId?: unknown; requestedAt?: Date | string; reason?: string | null; reviewedAt?: Date | null; reviewedBy?: unknown}[]}, now = new Date()) => {
  let changed = false;
  for (const entry of order.exchanges) {
    if (entry.status !== "requested" || entry.inspectionId) continue;
    const requestedAt = entry.requestedAt ? new Date(entry.requestedAt) : undefined;
    if (!requestedAt || Number.isNaN(requestedAt.getTime())) continue;
    if (now.getTime() - requestedAt.getTime() < EXCHANGE_REQUEST_WINDOW_MS) continue;
    entry.status = "declined";
    entry.reason = "Exchange request expired after 24 hours.";
    entry.reviewedAt = now;
    changed = true;
  }
  return changed;
};

export async function expirePendingExchangeRequestsService(now = new Date()) {
  const orders = await exchangeRepo.ordersWithPendingExchanges();
  let expired = 0;

  for (const order of orders) {
    const previousStatus = order.status;
    if (!expireStaleExchangeRequests(order, now)) continue;

    const releaseItems = shouldReleaseHeldExchangeStock(order as any)
      ? getUnexchangedHeldItems(order as any)
      : [];
    if (releaseItems.length) order.exchangeOriginalStockHeld = false;

    if (!(await exchangeRepo.saveOrder(order, previousStatus))) continue;
    if (releaseItems.length) {
      await exchangeRepo.restoreHeldStock({items: releaseItems as any} as any);
    }
    expired++;
  }

  return expired;
}

export async function handleExchange(
  id: string,
  user: string,
  input: ExchangeInput,
  exchangeId?: string,
) {
  if (exchangeId && !(await hasAdminAccessService(user))) {
    throw new HTTPError("Staff access required.", 403);
  }

  const order = await exchangeRepo.order(id);
  if (!order || (!exchangeId && String(order.userID) !== user)) {
    throw new HTTPError("Purchase not found.", 404);
  }
  if (order.damagePenaltyRentId) throw new HTTPError("A damage penalty purchase is ineligible for exchange.", 409);

  const previousStatus = order.status;
  const expired = expireStaleExchangeRequests(order);
  let expiredReleasedItems: {outfitId: string; variantId: string; size: string; quantity: number}[] = [];
  if (expired && shouldReleaseHeldExchangeStock(order as any)) {
    expiredReleasedItems = getUnexchangedHeldItems(order as any);
    order.exchangeOriginalStockHeld = false;
  }

  if (!exchangeId || input.decision === "complete") {
    if (order.status !== "cancelled" && order.status !== "received") {
      throw new HTTPError("Only received or cancelled purchases qualify for an exchange.", 409);
    }

    const payment = await exchangeRepo.payment(order._id, order.paymentID);
    if (!payment || payment.status !== "paid") {
      throw new HTTPError("Only fully paid purchases qualify for an exchange.", 409);
    }
  }

  if (expired) {
    if (!(await exchangeRepo.saveOrder(order, previousStatus))) {
      throw new HTTPError("This order changed. Refresh and try again.", 409);
    }
    if (expiredReleasedItems.length) {
      await exchangeRepo.restoreHeldStock({items: expiredReleasedItems as any} as any);
    }
    order.__v = ((order.__v as number | undefined) ?? 0) + 1;
  }

  const saveBaseStatus = order.status;
  const stockChanges: Parameters<typeof exchangeRepo.changeStock>[] = [];
  let declineReleasedItems: {outfitId: string; variantId: string; size: string; quantity: number}[] = [];

  if (exchangeId) {
    const exchangeIds = input.exchangeIds ?? [exchangeId];
    if (!Array.isArray(exchangeIds) || !exchangeIds.includes(exchangeId) ||
        new Set(exchangeIds).size !== exchangeIds.length ||
        exchangeIds.some((entryId) => typeof entryId !== "string" || !isObjectIdOrHexString(entryId))) {
      throw new HTTPError("Invalid exchange selection.", 400);
    }

    const entries = order.exchanges.filter((entry) => exchangeIds.includes(entry._id.toString()));
    if (entries.length !== exchangeIds.length) {
      throw new HTTPError("No pending exchange to review.", 409);
    }

    const reviewer = new mongoose.Types.ObjectId(user);
    const reviewedAt = new Date();
    if (input.decision === "decline") {
      if (entries.some((entry) => entry.status !== "requested" || entry.inspectionId)) {
        throw new HTTPError("Only exchanges that have not been inspected can be declined.", 409);
      }
      if (typeof input.reason !== "string" || !input.reason.trim() || input.reason.length > 500) {
        throw new HTTPError("Enter a reason of up to 500 characters.", 400);
      }
      if (input.units !== undefined) {
        const entry = entries[0];
        const selected = input.units;
        if (entries.length !== 1 || !entry || !Array.isArray(selected) || !selected.length ||
            new Set(selected).size !== selected.length) {
          throw new HTTPError("Choose garments from one pending exchange.", 400);
        }
        const index = order.exchanges.findIndex((exchange) => exchange._id.equals(entry._id));
        const assigned = assignExchangeUnits(order.items, order.exchanges)[index] ?? [];
        if (assigned.length !== entry.replacement.quantity ||
            selected.some((unit) => typeof unit !== "number" || !assigned.includes(unit))) {
          throw new HTTPError("Choose only garments included in this exchange.", 400);
        }
        splitExchangeUnits(order, entry, assigned, selected);
      }

      for (const entry of entries) {
        entry.reason = input.reason.trim();
        entry.status = "declined";
        entry.reviewedBy = reviewer;
        entry.reviewedAt = reviewedAt;
      }

      if (shouldReleaseHeldExchangeStock(order as any)) {
        declineReleasedItems = getUnexchangedHeldItems(order as any);
        order.exchangeOriginalStockHeld = false;
      }
    } else {
      if (input.decision !== "complete") {
        throw new HTTPError("Invalid exchange decision.", 400);
      }
      if (entries.some((entry) => entry.status !== "held" && entry.status !== "requested")) {
        throw new HTTPError("No pending exchange to review.", 409);
      }
      const neverLeftShop = order.status === "cancelled" && !order.receivedAt && order.cancelledFrom !== "received";

      let differenceCents = 0;
      for (const entry of entries) {
        const original = order.items[entry.itemIndex];
        if (!original) throw new HTTPError("Original item is unavailable.", 409);
        const replacement = entry.replacement;
        const settlementCents = Math.max(0, priceCents(replacement.price) - priceCents(original.price)) * replacement.quantity;
        differenceCents += settlementCents;
        entry.settlementCents = settlementCents;
        if (entry.status === "held") {
          if (await hasUnpaidExchangeDamage(String(entry._id))) {
            throw new HTTPError("Collect the full damage balance before handing over the replacement.", 409);
          }
          const inspection = await getDamageOperation(`exchange:${entry._id}`);
          if (!inspection?.replacementHandover?.recordedAt) {
            throw new HTTPError("Record handover photos for the replacement first.", 409);
          }
          continue;
        }
        if (!neverLeftShop || entry.status !== "requested" || entry.inspectionId) {
          throw new HTTPError("Finish the exchange inspection before handing over the replacement.", 409);
        }
        const outfit = await exchangeRepo.outfit(replacement.outfitId);
        const size = outfit?.variants.id(replacement.variantId)?.sizes.find((s) => s.size === replacement.size);
        const quantity = replacement.quantity;
        if (!outfit || !size || size.stock < quantity || !sameCategory(outfit.category, original.category)) {
          throw new HTTPError("Replacement is no longer available in the original category.", 409);
        }
        if (outfit.price == null || priceCents(outfit.price) !== priceCents(replacement.price)) {
          throw new HTTPError("The replacement price changed. Ask the customer to submit a new request.", 409);
        }

        stockChanges.push([replacement.outfitId, replacement.variantId, replacement.size, -quantity]);
        if (order.exchangeOriginalStockHeld) {
          stockChanges.push([original.outfitId, original.variantId, original.size, quantity]);
        }
      }

      if (differenceCents > 0 && input.collectedDifferenceCents !== differenceCents) {
        throw new HTTPError("Confirm collection of the full price difference before handing over the replacement.", 409);
      }

      const references = new Map<string, string>();
      for (const entry of entries) {
        const key = exchangeItemKey(entry.itemIndex, entry.replacement);
        const referenceID = references.get(key) ?? exchangeReference(entry._id.toString());
        references.set(key, referenceID);
        entry.referenceID ??= referenceID;
        if (entry.status !== "held") entry.restocked = Boolean(order.exchangeOriginalStockHeld);
        entry.status = "exchanged";
        entry.reviewedBy = reviewer;
        entry.reviewedAt = reviewedAt;
      }

      if (allOrderUnitsExchanged(order as any)) {
        order.status = "exchanged";
        order.exchangeOriginalStockHeld = false;
      }
    }
  } else {
    const batch = input.selections !== undefined || input.replacements !== undefined;
    const selections = new Map<number, number>();
    if (batch) {
      if (!Array.isArray(input.selections) || !input.selections.length ||
          !Array.isArray(input.replacements) || !input.replacements.length) {
        throw new HTTPError("Select original items and their replacements.", 400);
      }
      for (const selection of input.selections) {
        if (!selection || !Number.isSafeInteger(selection.itemIndex) ||
            !Number.isSafeInteger(selection.quantity) || selection.quantity < 1 ||
            selections.has(selection.itemIndex)) {
          throw new HTTPError("Invalid original item selection.", 400);
        }
        selections.set(selection.itemIndex, selection.quantity);
      }
    }

    const picked = new Map<number, number>();
    const draftEntries: {itemIndex: number; replacement: Snapshot; originalUnits: number[]}[] = [];
    const assignedUnits = assignExchangeUnits(order.items, order.exchanges);
    const usedUnits = order.items.map(() => new Set<number>());
    order.exchanges.forEach(({itemIndex}, index) => {
      for (const unit of assignedUnits[index] ?? []) usedUnits[itemIndex]?.add(unit);
    });
    const replacements: unknown[] = Array.isArray(input.replacements) ? input.replacements : [input];
    for (const pick of replacements) {
      if (!isExchangeInput(pick)) {
        throw new HTTPError("Invalid replacement selection.", 400);
      }
      const {itemIndex, outfitId, variantId, size, quantity = 1, unit} = pick;
      if (
        typeof itemIndex !== "number" ||
        !Number.isInteger(itemIndex) ||
        typeof outfitId !== "string" ||
        !isObjectIdOrHexString(outfitId) ||
        typeof variantId !== "string" ||
        !isObjectIdOrHexString(variantId) ||
        typeof size !== "string" ||
        typeof quantity !== "number" ||
        !Number.isSafeInteger(quantity) ||
        quantity < 1
      ) {
        throw new HTTPError("Invalid replacement selection.", 400);
      }

      const item = order.items[itemIndex];
      if (!item) {
        throw new HTTPError("Original item is unavailable.", 409);
      }
      if (item.outfitId.toLowerCase() === outfitId.toLowerCase()) {
        throw new HTTPError("Choose a different outfit for exchange.", 400);
      }

      const previouslyRequested = order.exchanges.filter((entry) => entry.itemIndex === itemIndex)
        .reduce((count, entry) => count + entry.replacement.quantity +
          (entry.status === "declined" ? 0 : entry.damagedQuantity ?? 0), 0);
      if (quantity > item.quantity - previouslyRequested - (picked.get(itemIndex) ?? 0)) {
        throw new HTTPError("The quantity exceeds the number of garments that have not already been requested for exchange.", 409);
      }
      const used = usedUnits[itemIndex];
      if (!used) throw new HTTPError("Original item is unavailable.", 409);
      const originalUnits = Array.from({length: item.quantity}, (_, index) => index + 1)
        .filter((number) => !used.has(number) && (unit === undefined || number === unit))
        .slice(0, quantity);
      if (originalUnits.length !== quantity) {
        throw new HTTPError("Select garments that have not already been requested for exchange.", 409);
      }

      const outfit = await exchangeRepo.outfit(outfitId);
      const variant = outfit?.variants.id(variantId);
      const stock = variant?.sizes.find((s) => s.size === size);
      if (
        !outfit ||
        !variant ||
        !stock ||
        stock.stock < 1 ||
        outfit.price == null ||
        !Number.isFinite(outfit.price) ||
        outfit.price < 0 ||
        !sameCategory(outfit.category, item.category)
      ) {
        throw new HTTPError("Choose an in-stock outfit from the same category.", 409);
      }

      const matchesSize = ({replacement}: {replacement: Snapshot}) =>
        replacement.outfitId === outfit.id && replacement.variantId === String(variant._id) && replacement.size === size;
      const pendingForSize = [...order.exchanges.filter((entry) => entry.status === "requested" && !entry.inspectionId), ...draftEntries]
        .filter(matchesSize).reduce((sum, entry) => sum + entry.replacement.quantity, 0);
      if (quantity > stock.stock - pendingForSize) {
        throw new HTTPError("The replacement size does not have enough stock for this quantity.", 409);
      }

      picked.set(itemIndex, (picked.get(itemIndex) ?? 0) + quantity);
      for (const number of originalUnits) used.add(number);
      const matching = draftEntries.find((entry) => entry.itemIndex === itemIndex && matchesSize(entry));
      if (matching) {
        matching.replacement.quantity += quantity;
        matching.originalUnits.push(...originalUnits);
      } else {
        draftEntries.push({itemIndex, originalUnits, replacement: {
          outfitId: outfit.id,
          variantId: String(variant._id),
          size,
          quantity,
          name: outfit.name,
          color: variant.color,
          category: outfit.category,
          price: outfit.price,
          imageURL: outfit.imageURL || item.imageURL,
        }});
      }
    }

    if (batch && (selections.size !== picked.size ||
        [...selections].some(([index, quantity]) => picked.get(index) !== quantity))) {
      throw new HTTPError("Choose a replacement for every selected unit before submitting.", 400);
    }
    order.exchanges.push(...draftEntries);
  }

  const applied: typeof stockChanges = [];
  try {
    for (const change of stockChanges) {
      if (!(await exchangeRepo.changeStock(...change))) {
        throw new HTTPError("Exchange stock changed. Refresh and try again.", 409);
      }
      applied.push(change);
    }

    if (!(await exchangeRepo.saveOrder(order, saveBaseStatus))) {
      throw new HTTPError("This order changed. Refresh and try again.", 409);
    }
    if (declineReleasedItems.length) {
      await exchangeRepo.restoreHeldStock({items: declineReleasedItems as any} as any);
    }
  } catch (error) {
    for (const [outfitId, variantId, size, delta] of applied.reverse()) {
      try {
        if (!(await exchangeRepo.changeStock(outfitId, variantId, size, -delta))) {
          console.error("Could not restore exchange stock for order", String(order._id));
        }
      } catch (rollbackError) {
        console.error("Could not restore exchange stock for order", String(order._id), rollbackError);
      }
    }

    throw error;
  }

  if (!exchangeId) {
    try {
      await exchangeRepo.notify(String(order._id), order.referenceID);
    } catch (error) {
      console.error("Could not notify staff about exchange", String(order._id), error);
    }
  }
}

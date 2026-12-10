import mongoose, {isObjectIdOrHexString} from "mongoose";
import {exchangeRepo} from "../repositories/ExchangeRepository.js";
import {HTTPError} from "../utils/HttpError.js";
import {hasAdminAccessService} from "./user.service.js";
import type {Snapshot} from "../interfaces/ISnapshot.js";
import {exchangeItemKey, exchangeReference} from "../utils/exchangeReference.js";

const sameCategory = (left: string, right: string) =>
  !!left.trim() && left.trim().toLowerCase() === right.trim().toLowerCase();

type ExchangeInput = {
  itemIndex?: unknown;
  outfitId?: unknown;
  variantId?: unknown;
  size?: unknown;
  quantity?: unknown;
  selections?: unknown;
  replacements?: unknown;
  exchangeIds?: unknown;
  decision?: unknown;
  reason?: unknown;
  settlementCents?: unknown;
};

const isExchangeInput = (value: unknown): value is ExchangeInput =>
  typeof value === "object" && value !== null;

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

  if (!exchangeId || input.decision === "complete") {
    if (order.status !== "cancelled") {
      throw new HTTPError("Only cancelled purchases qualify for an exchange.", 409);
    }

    const payment = await exchangeRepo.payment(order._id, order.paymentID);
    if (!payment || payment.status === "refunded" || !(payment.status === "paid" || payment.paidAt)) {
      throw new HTTPError("Only fully paid purchases qualify.", 409);
    }
  }

  const previousStatus = order.status;
  const stockChanges: Parameters<typeof exchangeRepo.changeStock>[] = [];

  if (exchangeId) {
    const exchangeIds = input.exchangeIds ?? [exchangeId];
    if (!Array.isArray(exchangeIds) || !exchangeIds.includes(exchangeId) ||
        new Set(exchangeIds).size !== exchangeIds.length ||
        exchangeIds.some((entryId) => typeof entryId !== "string" || !isObjectIdOrHexString(entryId))) {
      throw new HTTPError("Invalid exchange selection.", 400);
    }

    const entries = order.exchanges.filter((entry) => exchangeIds.includes(entry.id) && entry.status === "requested");
    if (entries.length !== exchangeIds.length) {
      throw new HTTPError("No pending exchange to review.", 409);
    }

    const reviewer = new mongoose.Types.ObjectId(user);
    const reviewedAt = new Date();
    if (input.decision === "decline") {
      if (typeof input.reason !== "string" || !input.reason.trim() || input.reason.length > 500) {
        throw new HTTPError("Enter a reason of up to 500 characters.", 400);
      }

      for (const entry of entries) {
        entry.reason = input.reason.trim();
        entry.status = "declined";
        entry.reviewedBy = reviewer;
        entry.reviewedAt = reviewedAt;
      }
    } else {
      if (input.decision !== "complete") {
        throw new HTTPError("Invalid exchange decision.", 400);
      }

      let totalDifference = 0;
      const settlements = new Map<string, number>();
      for (const entry of entries) {
        const replacement = entry.replacement;
        const original = order.items[entry.itemIndex];
        if (!original) {
          throw new HTTPError("Original item is unavailable.", 409);
        }

        const outfit = await exchangeRepo.outfit(replacement.outfitId);
        const size = outfit?.variants.id(replacement.variantId)?.sizes.find((s) => s.size === replacement.size);
        const quantity = replacement.quantity;
        if (!outfit || !size || size.stock < quantity || !sameCategory(outfit.category, original.category)) {
          throw new HTTPError("Replacement is no longer available in the original category.", 409);
        }

        const difference = (Math.round(replacement.price * 100) - Math.round(original.price * 100)) * quantity;
        totalDifference += difference;
        settlements.set(entry.id, difference);
        stockChanges.push([replacement.outfitId, replacement.variantId, replacement.size, -quantity]);
        if (order.exchangeOriginalStockHeld) {
          stockChanges.push([original.outfitId, original.variantId, original.size, quantity]);
        }

      }

      if (!Number.isSafeInteger(totalDifference) || (totalDifference !== 0 && input.settlementCents !== totalDifference)) {
        throw new HTTPError("Confirm the exact amount collected or returned before completing the exchange.", 409);
      }

      const references = new Map<string, string>();
      for (const entry of entries) {
        const key = exchangeItemKey(entry.itemIndex, entry.replacement);
        const referenceID = references.get(key) ?? exchangeReference(entry.id);
        references.set(key, referenceID);
        entry.referenceID = referenceID;
        entry.settlementCents = settlements.get(entry.id);
        entry.restocked = Boolean(order.exchangeOriginalStockHeld);
        entry.status = "exchanged";
        entry.reviewedBy = reviewer;
        entry.reviewedAt = reviewedAt;
      }

      const completed = order.exchanges.reduce((count, entry) =>
        count + (entry.status === "exchanged" ? entry.replacement.quantity : 0), 0);
      if (completed === order.items.reduce((sum, item) => sum + item.quantity, 0)) {
        order.status = "exchanged";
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
    const draftEntries: {itemIndex: number; replacement: Snapshot}[] = [];
    const replacements: unknown[] = Array.isArray(input.replacements) ? input.replacements : [input];
    for (const pick of replacements) {
      if (!isExchangeInput(pick)) {
        throw new HTTPError("Invalid replacement selection.", 400);
      }
      const {itemIndex, outfitId, variantId, size, quantity = 1} = pick;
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
      if (!item || item.outfitId === outfitId.toLowerCase()) {
        throw new HTTPError("Choose a different outfit.", 400);
      }

      const existing = order.exchanges.filter((e) => e.itemIndex === itemIndex && e.status !== "declined");
      const previouslyPicked = existing.reduce((sum, entry) => sum + entry.replacement.quantity, 0);
      if (quantity > item.quantity - previouslyPicked - (picked.get(itemIndex) ?? 0)) {
        throw new HTTPError("The quantity exceeds the number of units still eligible for exchange.", 409);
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
        !sameCategory(outfit.category, item.category)
      ) {
        throw new HTTPError("Choose an in-stock purchase outfit from the same category.", 409);
      }

      const matchesSize = ({replacement}: {replacement: Snapshot}) =>
        replacement.outfitId === outfit.id && replacement.variantId === variant.id && replacement.size === size;
      const pendingForSize = [...order.exchanges.filter((entry) => entry.status === "requested"), ...draftEntries]
        .filter(matchesSize).reduce((sum, entry) => sum + entry.replacement.quantity, 0);
      if (quantity > stock.stock - pendingForSize) {
        throw new HTTPError("The replacement size does not have enough stock for this quantity.", 409);
      }

      picked.set(itemIndex, (picked.get(itemIndex) ?? 0) + quantity);
      const matching = draftEntries.find((entry) => entry.itemIndex === itemIndex && matchesSize(entry));
      if (matching) {
        matching.replacement.quantity += quantity;
      } else {
        draftEntries.push({itemIndex, replacement: {
          outfitId: outfit.id,
          variantId: variant.id,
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

    if (!(await exchangeRepo.saveOrder(order, previousStatus))) {
      throw new HTTPError("This order changed. Refresh and try again.", 409);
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

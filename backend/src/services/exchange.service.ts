import mongoose, {isObjectIdOrHexString} from "mongoose";
import {exchangeRepo} from "../repositories/ExchangeRepository.js";
import {HTTPError} from "../utils/HttpError.js";
import {hasAdminAccessService} from "./user.service.js";

const sameCategory = (left: string, right: string) =>
  !!left.trim() && left.trim().toLowerCase() === right.trim().toLowerCase();

type ExchangeInput = {
  itemIndex?: unknown;
  outfitId?: unknown;
  variantId?: unknown;
  size?: unknown;
  decision?: unknown;
  reason?: unknown;
  restock?: unknown;
  settlementCents?: unknown;
};

export async function handleExchange(id: string, user: string, input: ExchangeInput, exchangeId?: string) {
  if (exchangeId && !(await hasAdminAccessService(user))) throw new HTTPError("Staff access required.", 403);
  return exchangeRepo.transaction(async (session) => {
    const order = await exchangeRepo.order(id, session);
    if (!order || (!exchangeId && String(order.userID) !== user)) throw new HTTPError("Purchase not found.", 404);
    if (!exchangeId || input.decision === "complete") {
      const payment = await exchangeRepo.payment(order._id, session, order.paymentID);
      if (!payment || payment.status === "refunded" || !(payment.status === "paid" || payment.paidAt)) {
        throw new HTTPError("Only fully paid purchases qualify.", 409);
      }
    }
    if (exchangeId) {
      const entry = order.exchanges.id(exchangeId);
      if (!entry || entry.status !== "requested") throw new HTTPError("No pending exchange to review.", 409);
      if (input.decision === "decline") {
        if (typeof input.reason !== "string" || !input.reason.trim() || input.reason.length > 500)
          throw new HTTPError("Enter a reason of up to 500 characters.", 400);
        entry.reason = input.reason.trim();
        entry.status = "declined";
      } else {
        if (input.decision !== "complete" || typeof input.restock !== "boolean")
          throw new HTTPError("Select a stock disposition.", 400);
        if (order.status !== "cancelled" && order.status !== "received")
          throw new HTTPError("Record pickup at handover before completing the exchange.", 409);
        const replacement = entry.replacement;
        const original = order.items[entry.itemIndex];
        if (!original) throw new HTTPError("Original item is unavailable.", 409);
        const outfit = await exchangeRepo.outfit(replacement.outfitId, session);
        const size = outfit?.variants.id(replacement.variantId)?.sizes.find((s) => s.size === replacement.size);
        if (!outfit || !size || size.stock < 1 || !sameCategory(outfit.category, original.category))
          throw new HTTPError("Replacement is no longer available in the original category.", 409);
        const difference = Math.round(replacement.price * 100) - Math.round(original.price * 100);
        if (!Number.isSafeInteger(difference) || (difference !== 0 && input.settlementCents !== difference)) {
          throw new HTTPError("Confirm the exact amount collected or returned before completing the exchange.", 409);
        }
        entry.settlementCents = difference;
        size.stock -= 1;
        await outfit.save({session});
        const restockOriginal = order.status === "received" && input.restock;
        if (restockOriginal) {
          const returned = await exchangeRepo.outfit(original.outfitId, session);
          const stock = returned?.variants.id(original.variantId)?.sizes.find((s) => s.size === original.size);
          if (!returned || !stock) throw new HTTPError("Original stock entry is unavailable.", 409);
          stock.stock += 1;
          await returned.save({session});
        }
        entry.restocked = restockOriginal;
        entry.status = "exchanged";
        const completed = order.exchanges.filter((e) => e.status === "exchanged").length;
        if (completed === order.items.reduce((sum, item) => sum + item.quantity, 0)) order.status = "exchanged";
      }
      entry.reviewedBy = new mongoose.Types.ObjectId(user);
      entry.reviewedAt = new Date();
    } else {
      if (order.status === "exchanged") {
        throw new HTTPError("All units in this purchase have already been exchanged.", 409);
      }
      const {itemIndex, outfitId, variantId, size} = input;
      if (
        typeof itemIndex !== "number" ||
        !Number.isInteger(itemIndex) ||
        typeof outfitId !== "string" ||
        !isObjectIdOrHexString(outfitId) ||
        typeof variantId !== "string" ||
        !isObjectIdOrHexString(variantId) ||
        typeof size !== "string"
      )
        throw new HTTPError("Invalid replacement selection.", 400);
      const item = order.items[itemIndex];
      if (!item || item.outfitId === outfitId.toLowerCase()) throw new HTTPError("Choose a different outfit.", 400);
      const existing = order.exchanges.filter((e) => e.itemIndex === itemIndex && e.status !== "declined");
      if (existing.some((e) => e.status === "requested") || existing.length >= item.quantity)
        throw new HTTPError("This item already has an exchange.", 409);
      const outfit = await exchangeRepo.outfit(outfitId, session);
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
      )
        throw new HTTPError("Choose an in-stock purchase outfit from the same category.", 409);
      order.exchanges.push({
        itemIndex,
        replacement: {
          outfitId,
          variantId,
          size,
          quantity: 1,
          name: outfit.name,
          color: variant.color,
          category: outfit.category,
          price: outfit.price,
          imageURL: outfit.imageURL || item.imageURL,
        },
      });
      await exchangeRepo.notify(String(order._id), order.referenceID, session);
    }
    await order.save({session});
  });
}

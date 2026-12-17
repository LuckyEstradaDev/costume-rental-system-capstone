import {Types, isObjectIdOrHexString} from "mongoose";
import {DamageModel, DamagePhotoModel} from "../models/DamageModel.js";
import {DamageOperationModel, type InspectedUnit, type StockChange} from "../models/DamageOperationModel.js";
import {OrderModel} from "../models/OrderModel.js";
import {RentModel} from "../models/RentModel.js";
import {OutfitModel} from "../models/OutfitModel.js";
import {PaymentModel} from "../models/PaymentModel.js";
import {UserModel} from "../models/UserModel.js";
import {entityIdentifierFilter} from "../utils/entityIdentifier.js";
import {HTTPError} from "../utils/HttpError.js";
import {NotificationRepository} from "./NotificationRepository.js";
import {notificationBuilder} from "../utils/notificationBuilder.js";

const notificationRepo = new NotificationRepository();

export type TransactionKind = "purchase" | "rent";
export type DamageCase = InstanceType<typeof DamageModel>;
export type DamageOperation = InstanceType<typeof DamageOperationModel>;

const orders = (id: string) => OrderModel.findOne(entityIdentifierFilter(id)).select("+handoverInspection +reservationDamage +cancellationReason");
const rents = (id: string) => RentModel.findOne(entityIdentifierFilter(id))
  .select("+handoverInspection +reservationDamage +cancellationReason +returnInspectionId +damageDepositSettlement");

export const getDamagePurchase = async (id: string) => orders(id);
export const getDamageRent = async (id: string) => rents(id);
export const getDamageTransaction = async (id: string) => (await orders(id)) ?? (await rents(id));

export function changeDamageTransaction(
  type: TransactionKind,
  filter: Record<string, unknown>,
  update: Record<string, unknown>,
  arrayFilters?: Record<string, unknown>[],
) {
  const options = arrayFilters ? {arrayFilters} : {};
  return type === "rent" ? RentModel.updateOne(filter, update, options) : OrderModel.updateOne(filter, update, options);
}

export const hasReservedStock = (orderId: Types.ObjectId) =>
  PaymentModel.exists({orderID: orderId, "reservation.stockDeducted": true});

export function readOutfitForDamage(id: string) {
  return OutfitModel.findOne(entityIdentifierFilter(id)).select("name referenceID variants category price");
}

export async function nextCaseReference(outfitId: string) {
  const outfit = await OutfitModel.findOneAndUpdate(
    {_id: outfitId, referenceID: {$type: "string", $ne: ""}},
    {$inc: {damageSequence: 1}},
    {returnDocument: "after", projection: {referenceID: 1, damageSequence: 1}},
  );
  if (!outfit?.referenceID || !outfit.damageSequence) {
    throw new HTTPError("The outfit needs an inventory reference before damage can be reported.", 409);
  }
  return `DMG-${outfit.referenceID}-${String(outfit.damageSequence).padStart(2, "0")}`;
}

const duplicateKey = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === 11000;

export async function startDamageOperation(
  key: string,
  draft: {
    kind: "return" | "exchange" | "inventory";
    target: Types.ObjectId;
    filedBy: string;
    exchangeId?: Types.ObjectId;
    units?: InspectedUnit[];
    stock?: StockChange[];
    cashDepositCents?: number;
    returnedCents?: number;
    depositReturnsConfirmed?: boolean;
  },
) {
  await DamageOperationModel.init();
  try {
    return await DamageOperationModel.findOneAndUpdate(
      {key}, {$setOnInsert: draft}, {upsert: true, returnDocument: "after", runValidators: true},
    ).orFail();
  } catch (error) {
    if (!duplicateKey(error)) throw error;
    return DamageOperationModel.findOne({key}).orFail();
  }
}

export async function createDamageCase(draft: Omit<Partial<DamageCase>, "outfitId" | "variantId"> & {
  operationId: Types.ObjectId;
  unitKey: string;
  outfitId: string;
  variantId: string;
}) {
  await DamageModel.init();
  const filter = {operationId: draft.operationId, unitKey: draft.unitKey};
  const existing = await DamageModel.findOne(filter);
  if (existing) return existing;

  const referenceID = await nextCaseReference(draft.outfitId);
  try {
    return await DamageModel.create({...draft, referenceID});
  } catch (error) {
    if (!duplicateKey(error)) throw error;
    return DamageModel.findOne(filter).orFail();
  }
}

export async function updateDamageStock(
  {outfitId, variantId, size, delta}: StockChange,
  key: string,
  recordMissing = false,
) {
  const variant = new Types.ObjectId(variantId);
  const missingKey = `${key}:missing`;
  const filter = {
    _id: outfitId,
    damageStockMovements: {$nin: [key, missingKey]},
  };
  const matchedVariant = (stock: Record<string, number> = {}) => ({
    $elemMatch: {_id: variant, sizes: {$elemMatch: {size, ...(Object.keys(stock).length ? {stock} : {})}}},
  });
  const moved = await OutfitModel.updateOne(
    {...filter, variants: matchedVariant(delta < 0 ? {$gte: -delta} : {})},
    {$inc: {"variants.$[variant].sizes.$[size].stock": delta}, $addToSet: {damageStockMovements: key}},
    {arrayFilters: [{"variant._id": variant}, {"size.size": size}]},
  );
  if (moved.modifiedCount) return "moved";
  if (recordMissing) {
    await OutfitModel.updateOne(
      {...filter, variants: matchedVariant({$lt: -delta})},
      {$addToSet: {damageStockMovements: missingKey}},
    );
  }

  const outfit = await OutfitModel.findById(outfitId).select("+damageStockMovements");
  if (outfit?.damageStockMovements?.includes(key)) return "moved";
  if (outfit?.damageStockMovements?.includes(missingKey)) return "missing";
  return "unavailable";
}

export const getDamageOperation = (key: string) => DamageOperationModel.findOne({key});
export const getPhotographedReplacements = (orderId: Types.ObjectId) =>
  DamageOperationModel.find({
    target: orderId, kind: "exchange", "replacementHandover.recordedAt": {$exists: true},
  }).select("exchangeId").lean();

export function saveReplacementHandover(
  exchangeId: Types.ObjectId, target: Types.ObjectId,
  handover: {evidence: {itemIndex: number; unit: number; photos: string[]; marks: string}[]; staff: string; recordedAt: Date},
) {
  return DamageOperationModel.updateOne(
    {exchangeId, target, kind: "exchange", finishedAt: {$ne: null}, "replacementHandover.recordedAt": null},
    {$set: {replacementHandover: handover}},
  );
}

export const finishDamageOperation = (id: Types.ObjectId) =>
  DamageOperationModel.updateOne({_id: id, finishedAt: null}, {$set: {finishedAt: new Date()}});

export const notifyRentalReturned = (user: string, reference: string, id: string) =>
  notificationRepo.create(user, notificationBuilder("returned-rent", reference, id));

export const setPreparedExchange = (
  orderId: Types.ObjectId,
  exchangeId: Types.ObjectId,
  inspectionId: Types.ObjectId,
  referenceID: string,
  restocked: boolean,
) => OrderModel.updateOne({
  _id: orderId,
  exchanges: {$elemMatch: {_id: exchangeId, inspectionId, status: "requested"}},
}, {
  $set: {
    "exchanges.$.referenceID": referenceID,
    "exchanges.$.status": "held",
    "exchanges.$.restocked": restocked,
  },
  $inc: {__v: 1},
});

export const getDamageCase = (id: string) =>
  isObjectIdOrHexString(id) ? DamageModel.findById(id) : DamageModel.findOne({referenceID: id});

export const getDamageCases = (filter: Record<string, unknown>) =>
  DamageModel.find(filter).sort({createdAt: -1});

export function damageInventoryPaymentFilter(payment: unknown): Record<string, unknown> | undefined {
  const outstanding = {$cond: [{$ne: [{$ifNull: ["$settlement.paidAt", null]}, null]}, 0, {$ifNull: ["$inspectionBalanceCents", {$subtract: [
    "$feeCents",
    {$add: [{$ifNull: ["$depositAppliedCents", 0]}, {$ifNull: ["$settlement.cents", 0]}]},
  ]}]}]};
  switch (payment) {
    case "no-penalty": return {feeCents: 0};
    case "pending": return {feeCents: {$gt: 0}, condition: "processing"};
    case "due": return {feeCents: {$gt: 0}, condition: {$ne: "processing"}, $expr: {$gt: [outstanding, 0]}};
    case "settled": return {feeCents: {$gt: 0}, condition: {$ne: "processing"}, $expr: {$lte: [outstanding, 0]}};
    default: return undefined;
  }
}

export async function getDamageCasePage(filter: Record<string, unknown>, requestedPage: number) {
  const pageSize = 20;
  const total = await DamageModel.countDocuments(filter);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const cases = await DamageModel.find(filter)
    .sort({createdAt: -1, _id: -1})
    .skip((page - 1) * pageSize)
    .limit(pageSize);
  return {cases, page, pageCount, total};
}

export async function getDamageReporterNames(cases: DamageCase[]) {
  const ids = [...new Set(cases.map(({filedBy}) => String(filedBy)))];
  const users = await UserModel.find({_id: {$in: ids}}).select("firstName lastName").lean();
  return new Map(users.map(({_id, firstName, lastName}) => [
    String(_id), [firstName, lastName].filter(Boolean).join(" "),
  ]));
}

export const changeDamageCase = (
  filter: Record<string, unknown>,
  update: Record<string, unknown>,
) => DamageModel.findOneAndUpdate(filter, update, {returnDocument: "after"});

export const saveDamagePhoto = (data: {
  filedBy: string;
  transactionId?: Types.ObjectId;
  mime: string;
  bytes: Buffer;
}) => DamagePhotoModel.create(data);

export const getDamagePhoto = (id: string) =>
  isObjectIdOrHexString(id) ? DamagePhotoModel.findById(id).select("+bytes") : null;

export const countDamagePhotos = (ids: string[], transactionId: Types.ObjectId | undefined, staff: string) =>
  DamagePhotoModel.countDocuments({_id: {$in: ids}, transactionId: transactionId ?? null, filedBy: staff});

export const isDamagePhotoCustomerVisible = (id: string, transactionId: Types.ObjectId) =>
  DamageModel.exists({transactionId, condition: {$ne: "processing"}, $or: [{beforePhotos: id}, {afterPhotos: id}]});

export function getUnaffectedReservationItems<T extends {quantity: number}>(
  items: T[],
  blocked: {state: string; itemIndex: number}[] | null = [],
) {
  const missing = new Map<number, number>();
  for (const entry of blocked ?? []) {
    if (entry.state === "missing") missing.set(entry.itemIndex, (missing.get(entry.itemIndex) ?? 0) + 1);
  }
  return items.flatMap((item, index) => {
    const quantity = item.quantity - (missing.get(index) ?? 0);
    return quantity > 0 ? [{item, itemIndex: index, quantity}] : [];
  });
}

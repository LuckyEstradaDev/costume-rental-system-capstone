import {Types, isObjectIdOrHexString, type PipelineStage} from "mongoose";
import {nanoid} from "nanoid";
import {DamageModel, DamagePhotoModel} from "../models/DamageModel.js";
import {DamageOperationModel, type InspectedUnit, type StockChange} from "../models/DamageOperationModel.js";
import {DamageWorkflowModel} from "../models/DamageWorkflowModel.js";
import {storeDamagePhoto} from "../services/damagePhotoStorage.service.js";
import {OrderModel} from "../models/OrderModel.js";
import {RentModel} from "../models/RentModel.js";
import {OutfitModel} from "../models/OutfitModel.js";
import {newPaymentReference, PaymentModel} from "../models/PaymentModel.js";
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
    lateFeeCents?: number;
    lateFeeReason?: string;
    rejectDamagedExchange?: boolean;
    depositReturnsConfirmed?: boolean;
  },
) {
  const existing = await getDamageOperation(key);
  if (existing) return existing;
  await DamageWorkflowModel.init();
  const operation = new DamageOperationModel({key, ...draft, createdAt: new Date(), updatedAt: new Date()});
  await operation.validate();
  const filter = {referenceID: `WORKFLOW:${key}`};
  try {
    const workflow = await DamageWorkflowModel.findOneAndUpdate(filter, {$setOnInsert: {
      _id: operation._id, documentType: "workflow", operationId: operation._id, unitKey: "workflow",
      operation: operation.toObject(),
    }}, {upsert: true, returnDocument: "after"}).orFail();
    if (!workflow.operation) throw new HTTPError("Damage operation is unavailable.", 409);
    return DamageOperationModel.hydrate(workflow.operation);
  } catch (error) {
    if (!duplicateKey(error)) throw error;
    const workflow = await DamageWorkflowModel.findOne(filter).orFail();
    if (!workflow.operation) throw error;
    return DamageOperationModel.hydrate(workflow.operation);
  }
}

export async function createDamageCase(draft: Omit<Partial<DamageCase>, "outfitId" | "variantId" | "rentalPenalty"> & {
  operationId: Types.ObjectId;
  unitKey: string;
  outfitId: string;
  variantId: string;
  rentalPenalty?: {lateFeeCents: number; lateFeeReason?: string | null};
}) {
  await DamageModel.init();
  const filter = {operationId: draft.operationId, unitKey: draft.unitKey};
  const existing = (await getDamageCases(filter))[0];
  if (existing) return existing;
  const workflow = await DamageWorkflowModel.exists({_id: draft.operationId, documentType: "workflow"});
  if (workflow) await attachDamagePhotos(draft.operationId, [...(draft.beforePhotos ?? []), ...(draft.afterPhotos ?? [])]);

  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 5; attempt++) {
    const referenceID = `DMG-${year}-${nanoid(6).toUpperCase()}`;
    try {
      if (!workflow) return await DamageModel.create({...draft, referenceID});
      const entry = new DamageModel({...draft, referenceID, createdAt: new Date(), updatedAt: new Date()});
      await entry.validate();
      const result = await DamageWorkflowModel.updateOne({
        _id: draft.operationId, documentType: "workflow",
        "cases.unitKey": {$ne: draft.unitKey}, "cases.referenceID": {$ne: referenceID},
      }, {$push: {cases: entry.toObject()}});
      if (result.modifiedCount) return entry;
    } catch (error) {
      if (!duplicateKey(error)) throw error;
    }
    const saved = (await getDamageCases(filter))[0];
    if (saved) return saved;
  }
  throw new HTTPError("Unable to assign a damage case reference. Please try again.", 503);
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

export async function restoreInspectedStock(movement: StockChange, key: string) {
  const result = await updateDamageStock(movement, key);
  if (result === "moved" || movement.delta < 0) return result;
  const outfit = await readOutfitForDamage(movement.outfitId);
  const originalSize = outfit?.variants.id(movement.variantId)?.sizes.some(({size}) => size === movement.size);
  return originalSize ? result : "missing";
}

export async function getDamageOperation(key: string) {
  const workflow = await DamageWorkflowModel.findOne({referenceID: `WORKFLOW:${key}`}).select("operation");
  return workflow?.operation ? DamageOperationModel.hydrate(workflow.operation) : DamageOperationModel.findOne({key});
}

export async function getPhotographedReplacements(orderId: Types.ObjectId) {
  const [legacy, workflows] = await Promise.all([DamageOperationModel.find({
    target: orderId, kind: "exchange", "replacementHandover.recordedAt": {$exists: true},
  }).select("exchangeId replacementHandover").lean(), DamageWorkflowModel.find({
    "operation.target": orderId, "operation.kind": "exchange", "operation.replacementHandover.recordedAt": {$exists: true},
  }).select("operation.exchangeId operation.replacementHandover").lean()]);
  return [...legacy, ...workflows.map(({operation}) => ({
    exchangeId: operation?.exchangeId, replacementHandover: operation?.replacementHandover,
  }))];
}

export async function saveReplacementHandover(
  exchangeId: Types.ObjectId, target: Types.ObjectId,
  handover: {evidence: {itemIndex: number; unit: number; photos: string[]; marks: string}[]; staff: string; recordedAt: Date},
) {
  const workflow = await DamageWorkflowModel.findOne({referenceID: `WORKFLOW:exchange:${exchangeId}`}).select("_id");
  if (workflow) {
    await attachDamagePhotos(workflow._id, handover.evidence.flatMap(({photos}) => photos));
    return DamageWorkflowModel.updateOne({
      _id: workflow._id, "operation.target": target,
      "operation.finishedAt": {$ne: null}, "operation.replacementHandover.recordedAt": null,
    }, {$set: {"operation.replacementHandover": handover}});
  }
  return DamageOperationModel.updateOne(
    {exchangeId, target, kind: "exchange", finishedAt: {$ne: null}, "replacementHandover.recordedAt": null},
    {$set: {replacementHandover: handover}},
  );
}

export async function finishDamageOperation(id: Types.ObjectId) {
  const update = await DamageWorkflowModel.updateOne(
    {_id: id, documentType: "workflow", "operation.finishedAt": null}, {$set: {"operation.finishedAt": new Date()}},
  );
  if (!update.matchedCount) {
    await DamageOperationModel.updateOne({_id: id, finishedAt: null}, {$set: {finishedAt: new Date()}});
  }
}

export const notifyRentalReturned = (user: string, reference: string, id: string) =>
  notificationRepo.create(user, notificationBuilder("returned-rent", reference, id));

export const setPreparedExchange = (
  orderId: Types.ObjectId,
  exchangeId: Types.ObjectId,
  inspectionId: Types.ObjectId,
  referenceID: string,
  restocked: boolean,
  damage?: {rejected: number; quantity: number; staff: Types.ObjectId; reason: string; photos: string[]},
) => OrderModel.updateOne({
  _id: orderId,
  exchanges: {$elemMatch: {_id: exchangeId, inspectionId, status: "requested"}},
}, {
  $set: {
    "exchanges.$.referenceID": referenceID,
    "exchanges.$.status": damage?.quantity === 0 ? "declined" : "held",
    "exchanges.$.restocked": restocked,
    ...(damage ? {
      "exchanges.$.damagedQuantity": damage.rejected,
      "exchanges.$.reason": damage.reason,
      "exchanges.$.damagePhotos": damage.photos,
      ...(damage.quantity ? {"exchanges.$.replacement.quantity": damage.quantity}
        : {"exchanges.$.reviewedAt": new Date(), "exchanges.$.reviewedBy": damage.staff}),
    } : {}),
  },
  $inc: {__v: 1},
});

export async function getDamageCase(id: string) {
  const filter = isObjectIdOrHexString(id) ? {_id: id} : {referenceID: id};
  return (await getDamageCases(filter))[0] ?? null;
}

function casePipeline(filter: Record<string, unknown>): PipelineStage[] {
  const cast = DamageModel.find(filter).cast();
  const indexed = Object.fromEntries(Object.entries(cast).filter(([field]) =>
    ["_id", "referenceID", "operationId", "transactionId", "outfitId", "onlinePayment.sessionId"].includes(field)));
  return [
    {$match: {$or: [
      {documentType: "workflow", cases: Object.keys(indexed).length ? {$elemMatch: indexed} : {$ne: []}},
      {documentType: {$exists: false}, migratedTo: {$exists: false}, ...indexed},
    ]}},
    {$project: {entries: {$cond: [{$eq: ["$documentType", "workflow"]}, "$cases", ["$$ROOT"]]}}},
    {$unwind: "$entries"},
    {$replaceWith: "$entries"},
    {$match: cast},
  ];
}

export async function getDamageCases(filter: Record<string, unknown>) {
  const cases = await DamageWorkflowModel.aggregate([...casePipeline(filter), {$sort: {createdAt: -1, _id: -1}}]);
  return cases.map((entry) => DamageModel.hydrate(entry));
}

export async function getRentalPenalty(transactionId: Types.ObjectId) {
  return (await getDamageCases({transactionId, source: "rental-penalty"}))[0] ?? null;
}

export async function saveRentalCaseDecisions(operationId: Types.ObjectId, revision: number, waivedUnits: string[]) {
  const filter = {operationId, source: "rental-return", purchasePriceCents: {$ne: null},
    $or: [{purchaseDecisionRevision: null}, {purchaseDecisionRevision: {$lt: revision}}]};
  for (const entry of await getDamageCases(filter)) {
    await changeDamageCase({...filter, _id: entry._id}, {
      $set: {purchaseWaived: waivedUnits.includes(entry.unitKey), purchaseDecisionRevision: revision},
    });
  }
}

export async function recordRentalPenaltyPayments(rent: NonNullable<Awaited<ReturnType<typeof getDamageRent>>>,
  purchaseBalanceCents: number,
  receipt: {method: string; paidAt: Date; lateFeeCents: number},
) {
  const referenceID = `ORD-${rent.createdAt.getFullYear()}-DAMAGE-${String(rent._id).toUpperCase()}`;
  if (purchaseBalanceCents > 0) {
    await recordPenaltyPayment(rent._id, purchaseBalanceCents / 100, "damage-purchase", receipt, `PAY-${referenceID}`);
  }
  if (receipt.lateFeeCents > 0) {
    await recordPenaltyPayment(rent._id, receipt.lateFeeCents / 100, "late-fee", receipt);
  }
}

export const markDamagePurchaseReceived = (referenceID: string, rentId: Types.ObjectId, receivedAt: Date) =>
  OrderModel.updateOne({referenceID, damagePenaltyRentId: rentId, status: "ready"}, {$set: {status: "received", receivedAt}});

async function recordPenaltyPayment(orderID: Types.ObjectId, totalAmount: number,
  kind: "damage-purchase" | "late-fee", receipt: {method: string; paidAt: Date}, legacyReference?: string,
) {
  await PaymentModel.init();
  // Earlier versions attached a damage payment to a separate purchase order.
  if (legacyReference && await PaymentModel.exists({referenceID: legacyReference, kind})) return;
  const filter = {orderID, kind};
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await PaymentModel.findOneAndUpdate(filter, {$setOnInsert: {
        referenceID: newPaymentReference(), totalAmount, status: "paid",
        method: receipt.method === "counter" ? "cash" : receipt.method, paidAt: receipt.paidAt,
      }}, {upsert: true, returnDocument: "after"}).orFail();
      return;
    } catch (error) {
      if (!duplicateKey(error)) throw error;
      if (await PaymentModel.exists(filter)) return;
    }
  }
  throw new HTTPError("Unable to assign a payment reference. Please try again.", 503);
}

export function damageInventoryPaymentFilter(payment: unknown): Record<string, unknown> | undefined {
  const outstanding = {$cond: [{$ne: [{$ifNull: ["$settlement.paidAt", null]}, null]}, 0, {$ifNull: ["$inspectionBalanceCents", {$subtract: [
    "$feeCents",
    {$add: [{$ifNull: ["$depositAppliedCents", 0]}, {$ifNull: ["$settlement.cents", 0]}]},
  ]}]}]};
  switch (payment) {
    case "no-penalty": return {$or: [{feeCents: 0, purchasePriceCents: null}, {purchaseWaived: true}]};
    case "pending": return {condition: "processing", $or: [{feeCents: {$gt: 0}}, {purchasePriceCents: {$ne: null}}]};
    case "due": return {$or: [
      {purchasePriceCents: {$ne: null}, purchaseWaived: {$ne: true}, condition: "held"},
      {purchasePriceCents: null, feeCents: {$gt: 0}, condition: {$ne: "processing"}, $expr: {$gt: [outstanding, 0]}},
    ]};
    case "settled": return {$or: [
      {condition: "purchased"},
      {purchasePriceCents: null, feeCents: {$gt: 0}, condition: {$ne: "processing"}, $expr: {$lte: [outstanding, 0]}},
    ]};
    default: return undefined;
  }
}

export async function getDamageCasePage(filter: Record<string, unknown>, requestedPage: number) {
  const pageSize = 20;
  const [count] = await DamageWorkflowModel.aggregate<{total: number}>([...casePipeline(filter), {$count: "total"}]);
  const total = count?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const rows = await DamageWorkflowModel.aggregate([
    ...casePipeline(filter), {$sort: {createdAt: -1, _id: -1}}, {$skip: (page - 1) * pageSize}, {$limit: pageSize},
  ]);
  const cases = rows.map((entry) => DamageModel.hydrate(entry));
  return {cases, page, pageCount, total};
}

export async function getDamageReporterNames(cases: DamageCase[]) {
  const ids = [...new Set(cases.map(({filedBy}) => String(filedBy)))];
  const users = await UserModel.find({_id: {$in: ids}}).select("firstName lastName").lean();
  return new Map(users.map(({_id, firstName, lastName}) => [
    String(_id), [firstName, lastName].filter(Boolean).join(" "),
  ]));
}

type CaseUpdate = Record<string, Record<string, unknown>>;

export async function changeDamageCase(
  filter: Record<string, unknown>,
  update: CaseUpdate,
) {
  const entry = (await getDamageCases(filter))[0];
  if (!entry) return null;
  const match = {...DamageModel.find(filter).cast(), _id: entry._id};
  const scope = {_id: entry.operationId, documentType: "workflow", cases: {$elemMatch: match}};
  const embeddedUpdate = Object.fromEntries(Object.entries(update).map(([operator, fields]) => [
    operator, Object.fromEntries(Object.entries(fields).map(([field, value]) => [`cases.$.${field}`, value])),
  ]));
  const result = await DamageWorkflowModel.findOneAndUpdate(scope, embeddedUpdate, {returnDocument: "after"});
  if (result) {
    const saved = result.cases.id(entry._id);
    return saved ? DamageModel.hydrate(saved.toObject()) : null;
  }
  return DamageModel.findOneAndUpdate({...match, migratedTo: {$exists: false}}, update, {returnDocument: "after", strictQuery: false});
}

export async function saveDamagePhoto(data: {
  filedBy: string;
  transactionId?: Types.ObjectId;
  mime: string;
  bytes: Buffer;
}) {
  const _id = new Types.ObjectId();
  const {bytes, ...metadata} = data;
  const stored = await storeDamagePhoto(DamageWorkflowModel.db.name, String(_id), bytes);
  await saveDamagePhotoDraft({_id, ...metadata, ...stored, createdAt: new Date()});
  return {_id};
}

type PhotoMetadata = {
  _id: Types.ObjectId; filedBy: Types.ObjectId | string; transactionId?: Types.ObjectId | null;
  mime: string; publicId: string; format: string; digest: string; createdAt?: Date | null;
};

export async function saveDamagePhotoDraft(photo: PhotoMetadata) {
  await DamageWorkflowModel.updateOne({referenceID: `PHOTO:${photo._id}`}, {$setOnInsert: {
    documentType: "photo-draft", operationId: photo._id, unitKey: "photo", photos: [photo],
  }}, {upsert: true});
}

export async function getStoredDamagePhoto(id: string) {
  if (!isObjectIdOrHexString(id)) return null;
  const workflow = await DamageWorkflowModel.findOne({"photos._id": id}, {"photos.$": 1}).lean();
  return workflow?.photos[0] ?? null;
}

export async function attachDamagePhotos(workflowId: Types.ObjectId, ids: string[]) {
  for (const id of new Set(ids)) {
    const photo = await getStoredDamagePhoto(id);
    if (!photo) continue;
    await DamageWorkflowModel.updateOne({
      _id: workflowId, documentType: "workflow", "photos._id": {$ne: photo._id},
    }, {$push: {photos: photo}});
    if (await DamageWorkflowModel.exists({_id: workflowId, "photos._id": photo._id})) {
      await DamageWorkflowModel.deleteOne({documentType: "photo-draft", referenceID: `PHOTO:${photo._id}`});
    }
  }
}

export async function getDamagePhoto(id: string) {
  if (!isObjectIdOrHexString(id)) return null;
  const stored = await getStoredDamagePhoto(id);
  if (stored) return stored;
  return DamagePhotoModel.findById(id).select("+bytes");
}

export async function countDamagePhotos(ids: string[], transactionId: Types.ObjectId | undefined, staff: string) {
  const photos = await Promise.all(ids.map(async (id) => (await getStoredDamagePhoto(id)) ??
    await DamagePhotoModel.findById(id).select("transactionId filedBy").lean()));
  return photos.filter((photo) => photo && String(photo.filedBy) === staff &&
    String(photo.transactionId ?? "") === String(transactionId ?? "")).length;
}

export async function isDamagePhotoCustomerVisible(id: string, transactionId: Types.ObjectId) {
  const exchange = await OrderModel.exists({
    _id: transactionId,
    exchanges: {$elemMatch: {status: {$in: ["held", "exchanged", "declined"]}, damagePhotos: id}},
  });
  if (exchange) return true;
  return (await getDamageCases({transactionId, condition: {$ne: "processing"}, $or: [{beforePhotos: id}, {afterPhotos: id}]})).length > 0;
}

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

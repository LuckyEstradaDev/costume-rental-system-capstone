import {validatePhoto} from "../services/uploadValidation.service.js";
import type {Response} from "express";
import type {ITokenRequest} from "../interfaces/ITokenReq.js";
import {HTTPError} from "../utils/HttpError.js";
import {sendErrorResponse} from "../utils/sendErrorResponse.js";
import * as repo from "../repositories/DamageRepository.js";
import * as inspection from "../services/damageInspection.service.js";
import * as inventory from "../services/damageInventory.service.js";
import * as payment from "../services/damagePayment.service.js";
import {readStoredDamagePhoto} from "../services/damagePhotoStorage.service.js";
import {finalizeRentalPenalty, recordPenaltyHandover, syncRentalCaseDecisions, syncRentalDeposit} from "../services/rentalPenalty.service.js";
import {hasAdminAccessService} from "../services/user.service.js";

const staffRole = (req: ITokenRequest) => ["admin", "staff"].includes(req.user?.role);
const actor = (req: ITokenRequest) => String(req.user?._id);
const param = (req: ITokenRequest, key = "id") => String(req.params[key] ?? "");

function showCase(entry: repo.DamageCase, staff: boolean, filedByName?: string) {
  return {
    id: String(entry._id),
    referenceID: entry.referenceID,
    source: entry.source,
    outfitId: String(entry.outfitId),
    outfitName: entry.outfitName,
    color: entry.color,
    size: entry.size,
    unit: entry.unit,
    area: entry.area,
    description: entry.description,
    beforePhotos: entry.beforePhotos,
    existingMarks: entry.existingMarks,
    afterPhotos: entry.afterPhotos,
    condition: entry.condition,
    feeReason: entry.feeReason,
    feeCents: entry.feeCents,
    purchasePriceCents: entry.purchasePriceCents,
    rentalCreditCents: entry.rentalCreditCents,
    waived: entry.purchaseWaived,
    unitKey: entry.unitKey,
    depositAppliedCents: entry.depositAppliedCents,
    inspectionId: entry.operationId,
    inspectionDepositCents: entry.inspectionDepositCents,
    depositReturnedCents: entry.depositReturnedCents,
    balanceCents: payment.damageBalanceCents(entry),
    paidVia: entry.settlement?.method,
    paidAt: entry.settlement?.paidAt,
    onlineState: entry.onlinePayment?.state,
    exchangeId: entry.exchangeId,
    createdAt: entry.createdAt,
    ...(staff ? {
      filedBy: entry.filedBy,
      filedByName,
      transactionId: entry.transactionId,
      reservationOutcome: entry.reservationOutcome,
      resolvedAt: entry.resolvedAt,
    } : {}),
  };
}

function endpoint(handler: (req: ITokenRequest, res: Response) => Promise<unknown>) {
  return async (req: ITokenRequest, res: Response) => {
    try {
      if (!req.user?._id) throw new HTTPError("Authentication required.", 401);
      await handler(req, res);
    } catch (error) {
      return sendErrorResponse(res, error, "Unable to complete this damage operation.");
    }
  };
}

export const listOrderDamage = endpoint(async (req, res) => {
  const transaction = await repo.getDamageTransaction(param(req));
  const staff = staffRole(req) && await hasAdminAccessService(actor(req));
  if (!transaction || (!staff && String(transaction.userID) !== actor(req))) {
    throw new HTTPError("Order not found.", 404);
  }
  const cases = await repo.getDamageCases({
    transactionId: transaction._id,
    ...(staff ? {source: {$ne: "rental-penalty"}} :
      {source: {$nin: ["inventory", "rental-penalty"]}, condition: {$ne: "processing"}}),
  });

  const names = staff ? await repo.getDamageReporterNames(cases) : new Map<string, string>();
  const penalty = transaction.type === "rent" && transaction.status === "returned" && transaction.rentalPenaltyPolicy
    ? await finalizeRentalPenalty(transaction._id) : null;
  const details = penalty?.rentalPenalty;
  if (penalty) await Promise.all([syncRentalDeposit(penalty), syncRentalCaseDecisions(penalty)]);
  const handover = await orderHandoverPhotos(transaction);
  res.json({
    handover,
    cases: cases.map((entry) => {
      const result = {...showCase(entry, staff, names.get(String(entry.filedBy))), orderReference: transaction.referenceID};
      if (entry.purchasePriceCents == null || !details || !penalty) return result;
      const waived = details.waivedUnits.includes(entry.unitKey);
      return {...result, waived, balanceCents: waived || penalty.settlement?.paidAt ? 0 : entry.feeCents,
        condition: !waived && details.finalizedAt && penalty.settlement?.paidAt ? "purchased" : entry.condition,
        paidVia: waived ? undefined : penalty.settlement?.method};
    }),
    ...(details && penalty ? {penalty: {
      id: String(penalty._id), dueCents: payment.damageBalanceCents(penalty), totalCents: penalty.feeCents,
      depositAppliedCents: penalty.depositAppliedCents, depositReturnedCents: penalty.depositReturnedCents,
      lateFeeCents: details.lateFeeReason ? details.lateFeeCents : undefined, lateFeeReason: details.lateFeeReason,
      handedOverAt: details.handedOverAt, paidAt: penalty.settlement?.paidAt,
      ...(staff ? {revision: details.revision} : {}),
    }} : {}),
  });
});

async function orderHandoverPhotos(transaction: NonNullable<Awaited<ReturnType<typeof repo.getDamageTransaction>>>) {
  return {
    original: (transaction.handoverInspection?.evidence ?? []).flatMap(({photos}) => photos),
    replacements: transaction.type === "purchase"
      ? [...new Set((await repo.getPhotographedReplacements(transaction._id))
        .flatMap(({replacementHandover}) => replacementHandover?.evidence.flatMap(({photos}) => photos) ?? []))]
      : [],
  };
}

export const getInspectionContext = endpoint(async (req, res) => {
  res.json(await inspection.getInspectionContext(param(req)));
});

export const listInventoryDamage = endpoint(async (req, res) => {
  const outfit = await repo.readOutfitForDamage(param(req));
  if (!outfit) throw new HTTPError("Outfit not found.", 404);
  const cases = await repo.getDamageCases({outfitId: outfit._id, source: {$ne: "rental-penalty"}});
  const names = await repo.getDamageReporterNames(cases);
  res.json({cases: cases.map((entry) => showCase(entry, true, names.get(String(entry.filedBy))))});
});

export const listDamagedOutfits = endpoint(async (req, res) => {
  const {condition, source, payment, search, page} = req.query;
  const conditions = ["processing", "held", "repairing", "repaired", "retired", "purchased"];
  if (condition !== undefined && condition !== "all" &&
      (typeof condition !== "string" || !conditions.includes(condition))) {
    throw new HTTPError("Invalid damage status filter.", 400);
  }
  if (source !== undefined &&
      (typeof source !== "string" || !["rental-return", "purchase-exchange", "inventory"].includes(source))) {
    throw new HTTPError("Invalid damage source filter.", 400);
  }
  const paymentFilter = repo.damageInventoryPaymentFilter(payment);
  if (payment !== undefined && !paymentFilter) {
    throw new HTTPError("Invalid damage payment filter.", 400);
  }
  if (search !== undefined && (typeof search !== "string" || search.length > 120)) {
    throw new HTTPError("Enter a search of up to 120 characters.", 400);
  }
  const requestedPage = page === undefined ? 1 : typeof page === "string" ? Number(page) : NaN;
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) {
    throw new HTTPError("Invalid page number.", 400);
  }

  const term = typeof search === "string" ? search.trim() : "";
  const literal = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const filter: Record<string, unknown> = {
    ...(condition && condition !== "all" ? {condition} : {}),
    source: source ?? {$ne: "rental-penalty"},
    ...(paymentFilter ? {$and: [paymentFilter]} : {}),
    ...(literal ? {$or: ["referenceID", "outfitName", "color", "size", "area"].map((field) => ({
      [field]: {$regex: literal, $options: "i"},
    }))} : {}),
  };
  const result = await repo.getDamageCasePage(filter, requestedPage);
  const names = await repo.getDamageReporterNames(result.cases);
  res.json({
    ...result,
    cases: result.cases.map((entry) => showCase(entry, true, names.get(String(entry.filedBy)))),
  });
});

export const postHandover = endpoint(async (req, res) => {
  res.json(await inspection.recordHandoverInspection(param(req), actor(req), req.body));
});

export const postReturnInspection = endpoint(async (req, res) => {
  await inspection.inspectRentalReturn(param(req), actor(req), req.body);
  res.sendStatus(204);
});

export const postExchangeInspection = endpoint(async (req, res) => {
  await inspection.inspectPurchaseExchange(param(req), param(req, "exchangeId"), actor(req), req.body);
  res.sendStatus(204);
});

export const postReplacementHandover = endpoint(async (req, res) => {
  await inspection.recordReplacementHandover(param(req), param(req, "exchangeId"), actor(req), req.body);
  res.sendStatus(204);
});

export const postInventoryDamage = endpoint(async (req, res) => {
  const created = await inventory.reportInventoryDamage(actor(req), req.body);
  if (!created) throw new HTTPError("Damage case not found.", 404);
  res.status(201).json(showCase(created, true));
});

export const retryInventoryDamage = endpoint(async (req, res) => {
  const entry = await inventory.retryInventoryDamage(param(req));
  if (!entry) throw new HTTPError("Damage case not found.", 404);
  res.json(showCase(entry, true));
});

export const postPenaltyHandover = endpoint(async (req, res) => {
  const rent = await repo.getDamageRent(param(req));
  if (!rent) throw new HTTPError("Rental not found.", 404);
  await recordPenaltyHandover(rent._id, actor(req));
  res.sendStatus(204);
});

export const createDamageCheckout = endpoint(async (req, res) => {
  res.json(await payment.startDamageCheckout(param(req), req.body?.cents, req.body?.revision));
});

export const startDamageCounterPayment = endpoint(async (req, res) => {
  res.json(await payment.prepareCounterPayment(param(req), req.body?.cents, req.body?.revision));
});

export const confirmDamageCounterPayment = endpoint(async (req, res) => {
  await payment.settleDamageAtCounter(param(req), actor(req), req.body);
  res.sendStatus(204);
});


export const postDamagePhoto = endpoint(async (req, res) => {
  if (!req.file) throw new HTTPError("Choose a photo.", 400);
  const bytes = req.file.buffer;
  const mime = validatePhoto(req.file);

  const target = req.params.id ? await repo.getDamageTransaction(param(req)) : null;
  if (req.params.id && !target) throw new HTTPError("Order not found.", 404);

  const photo = await repo.saveDamagePhoto({
    filedBy: actor(req),
    ...(target ? {transactionId: target._id} : {}),
    mime,
    bytes,
  });
  res.status(201).json({id: String(photo._id)});
});

export const readDamagePhoto = endpoint(async (req, res) => {
  const id = param(req);
  const photo = await repo.getDamagePhoto(id);
  if (!photo) throw new HTTPError("Photo not found.", 404);
  const staff = staffRole(req) && await hasAdminAccessService(actor(req));
  if (!staff) {
    const target = photo.transactionId && await repo.getDamageTransaction(String(photo.transactionId));
    if (!target || String(target.userID) !== actor(req)) {
      throw new HTTPError("Photo not found.", 404);
    }
    const handover = await orderHandoverPhotos(target);
    if (!handover.original.includes(id) && !handover.replacements.includes(id) &&
        !await repo.isDamagePhotoCustomerVisible(id, target._id)) throw new HTTPError("Photo not found.", 404);
  }
  const bytes = "publicId" in photo ? await readStoredDamagePhoto(photo) : photo.bytes;
  res.type(photo.mime).set({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  }).send(bytes);
});

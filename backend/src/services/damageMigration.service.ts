import {isDeepStrictEqual} from "node:util";
import {Types} from "mongoose";
import {DamageModel, DamagePhotoModel} from "../models/DamageModel.js";
import {DamageOperationModel} from "../models/DamageOperationModel.js";
import {DamageWorkflowModel} from "../models/DamageWorkflowModel.js";
import {attachDamagePhotos, getDamageCases, getStoredDamagePhoto, saveDamagePhotoDraft} from "../repositories/DamageRepository.js";
import {damagePhotoDigest, readStoredDamagePhoto, storeDamagePhoto} from "./damagePhotoStorage.service.js";

export type DamageMigrationMode = "inspect" | "apply" | "verify";

async function legacyCases(operationId: Types.ObjectId) {
  const rows = await DamageModel.collection.find({operationId, documentType: {$exists: false}}).sort({_id: 1}).toArray();
  return rows.map(({migratedTo: _migratedTo, ...entry}) => entry);
}

export async function migrateDamageRecords(mode: DamageMigrationMode, storage = {
  store: storeDamagePhoto,
  read: readStoredDamagePhoto,
}) {
  const counts = {
    operations: await DamageOperationModel.collection.countDocuments(),
    garmentsAndSettlements: await DamageModel.collection.countDocuments({documentType: {$exists: false}}),
    photos: await DamagePhotoModel.collection.countDocuments(),
  };
  if (mode === "inspect") return counts;
  if (mode === "apply") await Promise.all([DamageModel.init(), DamageWorkflowModel.init()]);

  let photoCount = 0;
  for await (const photo of DamagePhotoModel.find().select("+bytes").lean().cursor()) {
    const id = String(photo._id);
    let reference = await getStoredDamagePhoto(id);
    const bytes = Buffer.isBuffer(photo.bytes) ? photo.bytes : Buffer.from(photo.bytes.buffer);
    if (!reference && mode === "apply") {
      const stored = await storage.store(DamageWorkflowModel.db.name, id, bytes);
      await saveDamagePhotoDraft({
        ...stored, _id: photo._id, mime: photo.mime, filedBy: photo.filedBy,
        ...(photo.transactionId ? {transactionId: photo.transactionId} : {}), createdAt: photo.createdAt,
      });
      reference = await getStoredDamagePhoto(id);
    }
    const matches = reference && reference.mime === photo.mime &&
      String(reference.filedBy) === String(photo.filedBy) &&
      String(reference.transactionId ?? "") === String(photo.transactionId ?? "") &&
      damagePhotoDigest(await storage.read(reference)) === damagePhotoDigest(bytes);
    if (!matches) throw new Error("Damage photo verification failed. Legacy records were retained.");
    photoCount++;
  }

  let operationCount = 0;
  let caseCount = 0;
  for await (const operation of DamageOperationModel.collection.find()) {
    const operationId = operation._id;
    const cases = await legacyCases(operationId);
    const referenceID = `WORKFLOW:${operation.key}`;
    const photoIds = new Set<string>();
    for (const entry of cases) {
      for (const photo of [...(entry.beforePhotos ?? []), ...(entry.afterPhotos ?? [])]) photoIds.add(photo);
    }
    for (const unit of operation.units ?? []) for (const photo of unit.photos) photoIds.add(photo);
    for (const unit of operation.replacementHandover?.evidence ?? []) for (const photo of unit.photos) photoIds.add(photo);
    if (mode === "apply") {
      await DamageWorkflowModel.collection.updateOne({referenceID}, {$setOnInsert: {
        _id: operationId, documentType: "workflow", source: "rental-penalty", operationId, unitKey: "workflow",
        operation, cases, photos: [], createdAt: operation.createdAt, updatedAt: operation.updatedAt,
      }}, {upsert: true});
      await attachDamagePhotos(operationId, [...photoIds]);
    }
    const workflow = await DamageWorkflowModel.collection.findOne({referenceID});
    const copiedCases = [...(workflow?.cases ?? [])].sort((a, b) => String(a._id).localeCompare(String(b._id)));
    const copiedPhotos = new Set((workflow?.photos ?? []).map((photo: {_id: Types.ObjectId}) => String(photo._id)));
    if (!workflow || !isDeepStrictEqual(workflow.operation, operation) ||
      !isDeepStrictEqual(copiedCases, cases) || [...photoIds].some((id) => !copiedPhotos.has(id))) {
      throw new Error("Damage workflow verification failed. Check for orphaned evidence or writes during migration.");
    }
    if (mode === "apply" && cases.length) {
      await DamageModel.collection.updateMany({_id: {$in: cases.map(({_id}) => _id)}}, {$set: {migratedTo: operationId}});
    }
    if (mode === "verify" && await DamageModel.collection.countDocuments({
      operationId, documentType: {$exists: false}, migratedTo: {$ne: operationId},
    })) throw new Error("Legacy damage cases are still active. Complete migration before cleanup.");
    if (mode === "verify") {
      const visible = await getDamageCases({operationId});
      const visibleIds = new Set(visible.map(({_id}) => String(_id)));
      if (visible.length !== cases.length || cases.some(({_id}) => !visibleIds.has(String(_id)))) {
        throw new Error("Damage records did not resolve through the application repository.");
      }
    }
    operationCount++;
    caseCount += cases.length;
  }
  if (operationCount !== counts.operations || caseCount !== counts.garmentsAndSettlements || photoCount !== counts.photos) {
    throw new Error("Damage migration counts changed or orphaned cases exist. Legacy collections were retained.");
  }
  for await (const workflow of DamageWorkflowModel.find({documentType: "workflow"}).cursor()) {
    const casePhotos = workflow.cases.flatMap(({beforePhotos, afterPhotos}) => [...beforePhotos, ...afterPhotos]);
    const returnPhotos = (workflow.operation?.units ?? []).flatMap(({photos}) => photos);
    const replacementPhotos = (workflow.operation?.replacementHandover?.evidence ?? []).flatMap(({photos}) => photos);
    const embedded = new Set(workflow.photos.map(({_id}) => String(_id)));
    const missing = [...new Set([...casePhotos, ...returnPhotos, ...replacementPhotos])].filter((id) => !embedded.has(id));
    if (missing.length && mode === "apply") await attachDamagePhotos(workflow._id, missing);
    if (missing.length && !await DamageWorkflowModel.exists({_id: workflow._id, "photos._id": {$all: missing}})) {
      throw new Error("A damage workflow still has evidence without an embedded photo reference.");
    }
  }
  return counts;
}

export async function removeVerifiedLegacyDamageRecords(storage?: Parameters<typeof migrateDamageRecords>[1]) {
  const counts = await migrateDamageRecords("verify", storage);
  const removed = await DamageModel.collection.deleteMany({
    documentType: {$exists: false}, migratedTo: {$exists: true},
  });
  if (removed.deletedCount !== counts.garmentsAndSettlements) {
    throw new Error("Legacy damage cases changed during cleanup. The old collections were retained.");
  }
  if (counts.operations) await DamageOperationModel.collection.drop();
  if (counts.photos) await DamagePhotoModel.collection.drop();
  return counts;
}

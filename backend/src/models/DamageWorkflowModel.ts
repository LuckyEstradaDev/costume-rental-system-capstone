import mongoose, {Schema} from "mongoose";
import {DamageModel, damageSchema} from "./DamageModel.js";
import {operationSchema} from "./DamageOperationModel.js";

const caseSchema = damageSchema.clone();
caseSchema.clearIndexes();
for (const path of ["referenceID", "operationId", "transactionId", "outfitId"]) {
  caseSchema.path(path).index(false);
}

const embeddedOperation = operationSchema.clone();
embeddedOperation.clearIndexes();
embeddedOperation.path("key").index(false);
embeddedOperation.path("target").index(false);

const photoSchema = new Schema({
  transactionId: Schema.Types.ObjectId,
  filedBy: {type: Schema.Types.ObjectId, required: true},
  mime: {type: String, required: true},
  publicId: {type: String, required: true},
  format: {type: String, required: true},
  digest: {type: String, required: true},
  createdAt: Date,
});

const workflowSchema = new Schema({
  documentType: {type: String, enum: ["workflow", "photo-draft"], required: true},
  source: {type: String, default: "rental-penalty"},
  referenceID: {type: String, required: true},
  operationId: {type: Schema.Types.ObjectId, required: true},
  unitKey: {type: String, required: true},
  operation: embeddedOperation,
  cases: [caseSchema],
  photos: [photoSchema],
}, {timestamps: true, collection: DamageModel.collection.name});

workflowSchema.index({"cases.referenceID": 1}, {
  unique: true, partialFilterExpression: {"cases.referenceID": {$exists: true}},
});
workflowSchema.index({"cases._id": 1});
workflowSchema.index({"cases.transactionId": 1});
workflowSchema.index({"cases.outfitId": 1});
workflowSchema.index({"cases.onlinePayment.sessionId": 1});
workflowSchema.index({"operation.target": 1});
workflowSchema.index({"photos._id": 1});

export const DamageWorkflowModel = mongoose.model("DamageWorkflow", workflowSchema);

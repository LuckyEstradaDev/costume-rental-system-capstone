import {Schema} from "mongoose";

export const garmentEvidenceSchema = new Schema({
  itemIndex: {type: Number, required: true},
  unit: {type: Number, required: true},
  photos: {type: [String], required: true},
  marks: String,
}, {_id: false});

export const damageInspectionSchema = new Schema({
  evidence: {type: [garmentEvidenceSchema], required: true},
  staff: {type: Schema.Types.ObjectId, required: true},
  recordedAt: {type: Date, required: true},
}, {_id: false});

export const reservationDamageSchema = new Schema({
  caseId: {type: Schema.Types.ObjectId, required: true},
  itemIndex: {type: Number, required: true},
  state: {type: String, enum: ["checking", "missing"], required: true},
}, {_id: false});

export const returnDamageSchema = new Schema({
  inspectionId: {type: Schema.Types.ObjectId, required: true},
  cashDepositCents: {type: Number, required: true},
  returnedCents: {type: Number, required: true},
  staff: {type: Schema.Types.ObjectId, required: true},
  recordedAt: {type: Date, required: true},
}, {_id: false});

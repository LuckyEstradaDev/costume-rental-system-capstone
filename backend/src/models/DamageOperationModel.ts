import mongoose, {Schema} from "mongoose";
import {damageInspectionSchema} from "./DamageFields.js";

export interface StockChange {
  outfitId: string;
  variantId: string;
  size: string;
  delta: number;
}

export interface InspectedUnit {
  itemIndex: number;
  unit: number;
  photos: string[];
  area?: string;
  description?: string;
  feeReason?: string;
  feeCents: number;
  purchasePriceCents?: number;
  rentalCreditCents?: number;
  depositAppliedCents: number;
}

export const operationSchema = new Schema({
  key: {type: String, required: true, unique: true},
  kind: {type: String, enum: ["return", "exchange", "inventory"], required: true},
  target: {type: Schema.Types.ObjectId, required: true, index: true},
  exchangeId: Schema.Types.ObjectId,
  filedBy: {type: Schema.Types.ObjectId, required: true},
  units: {type: [new Schema<InspectedUnit>({
    itemIndex: Number, unit: Number, photos: [String], area: String,
    description: String, feeReason: String, feeCents: Number, depositAppliedCents: Number,
    purchasePriceCents: Number, rentalCreditCents: Number,
  }, {_id: false})], default: undefined},
  stock: {type: [new Schema<StockChange>({
    outfitId: String, variantId: String, size: String, delta: Number,
  }, {_id: false})], default: undefined},
  cashDepositCents: Number,
  returnedCents: Number,
  lateFeeCents: Number,
  lateFeeReason: String,
  rejectDamagedExchange: Boolean,
  depositReturnsConfirmed: Boolean,
  finishedAt: Date,
  replacementHandover: damageInspectionSchema,
}, {timestamps: true, autoCreate: false, autoIndex: false});

export const DamageOperationModel = mongoose.model("DamageOperations", operationSchema);

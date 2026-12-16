import mongoose, {Schema} from "mongoose";

export const damageSources = ["rental-return", "purchase-exchange", "inventory"] as const;
export type DamageSource = typeof damageSources[number];

const damageSchema = new Schema({
  referenceID: {type: String, required: true, unique: true},
  source: {type: String, enum: damageSources, required: true},
  operationId: {type: Schema.Types.ObjectId, required: true, index: true},
  unitKey: {type: String, required: true},
  transactionId: {type: Schema.Types.ObjectId, index: true},
  exchangeId: Schema.Types.ObjectId,
  customerId: Schema.Types.ObjectId,
  outfitId: {type: Schema.Types.ObjectId, required: true, index: true},
  variantId: {type: Schema.Types.ObjectId, required: true},
  outfitName: {type: String, required: true},
  color: {type: String, required: true},
  size: {type: String, required: true},
  unit: Number,
  itemIndex: Number,
  area: {type: String, required: true},
  description: {type: String, required: true},
  beforePhotos: [String],
  existingMarks: String,
  afterPhotos: [String],
  filedBy: {type: Schema.Types.ObjectId, required: true},
  condition: {type: String, enum: ["processing", "held", "repairing", "repaired", "retired"], default: "processing", required: true},
  resolvedBy: Schema.Types.ObjectId,
  resolvedAt: Date,
  feeReason: String,
  feeCents: {type: Number, required: true},
  depositAppliedCents: {type: Number, required: true},
  depositReturnedCents: {type: Number, required: true},
  reservationOutcome: {type: String, enum: ["substituted", "missing"]},
  inspectionBalanceCents: Number,
  inspectionDepositCents: Number,
  paymentCaseIds: {type: [String], default: undefined},
  paymentTotalCents: Number,
  settlement: {
    method: {type: String, enum: ["counter", "paymongo"]},
    cents: Number,
    paidAt: Date,
    staff: Schema.Types.ObjectId,
    providerPaymentId: String,
  },
  onlinePayment: {
    state: {type: String, enum: ["creating", "open", "closing", "closed"]},
    sessionId: String,
    checkoutUrl: String,
  },
  onlineAttempt: {type: Number, default: 0},
}, {timestamps: true});

damageSchema.index({operationId: 1, unitKey: 1}, {unique: true});
damageSchema.index({"onlinePayment.sessionId": 1}, {unique: true, sparse: true});
export const DamageModel = mongoose.model("DamageCases", damageSchema);

const photoSchema = new Schema({
  transactionId: {type: Schema.Types.ObjectId, index: true},
  filedBy: {type: Schema.Types.ObjectId, required: true},
  mime: {type: String, required: true},
  bytes: {type: Buffer, required: true, select: false},
}, {timestamps: true});
export const DamagePhotoModel = mongoose.model("DamagePhotos", photoSchema);

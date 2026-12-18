import mongoose, {Schema} from "mongoose";
import {snapshotSchema} from "./SnapshotModel.js";
import {nanoid} from "nanoid";
import {damageInspectionSchema, reservationDamageSchema} from "./DamageFields.js";

const orderSchema = new mongoose.Schema(
  {
    userID: {
      type: Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    referenceID: {
      type: String,
      unique: true,
      required: true,
    },

    type: {
      type: String,
      enum: ["purchase"],
      default: "purchase",
      required: true,
    },

    items: [snapshotSchema],
    damagePenaltyRentId: Schema.Types.ObjectId,
    damageRentalCreditCents: Number,
    handoverInspection: {type: damageInspectionSchema, select: false},
    reservationDamage: {type: [reservationDamageSchema], default: undefined, select: false},
    cancellationReason: {type: String, select: false},
    exchanges: [{
      referenceID: String,
      itemIndex: {type: Number, required: true},
      replacement: {type: snapshotSchema, required: true},
      status: {type: String, enum: ["requested", "held", "exchanged", "declined"], default: "requested"},
      inspectionId: Schema.Types.ObjectId,
      originalUnits: [Number],
      requestedAt: {type: Date, default: Date.now},
      reviewedAt: Date,
      reviewedBy: Schema.Types.ObjectId,
      restocked: Boolean,
      settlementCents: Number,
      reason: String,
      damagedQuantity: Number,
      damagePhotos: {type: [String], default: undefined},
    }],

    isPackage: {
      type: Boolean,
      default: false,
    },

    totalAmount: {
      type: Number,
      required: true,
    },

    status: {
      type: String,
      enum: ["pending", "reserved", "ready", "received", "cancelled", "exchanged"],
      default: "pending",
    },

    readyAt: Date,
    receivedAt: Date,

    refundRequested: {
      type: Boolean,
      default: false,
    },

    cancelledAt: {
      type: Date,
    },
    exchangeOriginalStockHeld: Boolean,

    cancelledFrom: {
      type: String,
      enum: ["pending", "reserved", "ready", "received", "cancelled"],
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
    },

    paymentID: {
      type: Schema.Types.ObjectId,
    },
  },
  {
    timestamps: true,
  },
);

orderSchema.pre("validate", function () {
  if (!this.referenceID) {
    const year = new Date().getFullYear();

    this.referenceID = `ORD-${year}-${nanoid(6).toUpperCase()}`;
  }
});

export const OrderModel = mongoose.model("Orders", orderSchema);

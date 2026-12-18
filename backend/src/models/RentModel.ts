import mongoose, {Schema} from "mongoose";
import {snapshotSchema} from "./SnapshotModel.js";
import {nanoid} from "nanoid";
import {securityDepositSchema} from "./SecurityDeposit.js";
import {addressSchema} from "./addressSchema.js";
import {damageInspectionSchema, reservationDamageSchema, returnDamageSchema} from "./DamageFields.js";

const rentSchema = new mongoose.Schema(
  {
    userID: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "Users", // optional but recommended
    },

    referenceID: {
      type: String,
      unique: true,
      required: true,
    },

    type: {
      type: String,
      enum: ["rent"],
      default: "rent",
      required: true,
    },

    // aligned with Order.items
    items: {
      type: [snapshotSchema],
      required: true,
    },
    handoverInspection: {type: damageInspectionSchema, select: false},
    reservationDamage: {type: [reservationDamageSchema], default: undefined, select: false},
    returnInspectionId: {type: Schema.Types.ObjectId, select: false},
    damageDepositSettlement: {type: returnDamageSchema, select: false},
    rentalPenaltyPolicy: {type: Boolean},
    cancellationReason: {type: String, select: false},

    rentalDays: {
      type: Number,
      required: true,
      min: 1,
    },

    //the date the customer plans to use/attend the event
    eventDate: {
      type: Date,
    },

    //this is the time pickuped by the customer
    pickupTime: {
      type: Date,
    },

    // should NOT be required initially
    //the time returned by the user
    //this
    returnTime: {
      type: Date,
    },

    duedate: {
      type: Date,
    },

    // added financial tracking
    totalAmount: {
      type: Number,
      required: true,
    },

    status: {
      type: String,
      enum: [
        "pending",
        "reserved",
        "ready",
        "active",
        "overdue",
        "returned",
        "cancelled",
      ],
      default: "pending",
    },

    readyAt: Date,

    refundRequested: {
      type: Boolean,
      default: false,
    },

    cancelledAt: {
      type: Date,
    },

    cancelledFrom: {
      type: String,
      enum: [
        "pending",
        "reserved",
        "ready",
        "active",
        "overdue",
        "returned",
        "cancelled",
      ],
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
    },

    // dedup flags: ensure each rent notifies the user at most once per type
    overdueNotified: {
      type: Boolean,
      default: false,
    },

    nearOverdueNotified: {
      type: Boolean,
      default: false,
    },

    paymentID: {
      type: Schema.Types.ObjectId,
      ref: "Payment",
    },

    isPackage: {
      type: Boolean,
      default: false,
    },

    // snapshot of the contact address at the time the rent was placed
    address: {
      type: addressSchema,
      default: undefined,
    },

    additionalSecurityDeposits: {type: [securityDepositSchema], default: undefined},
    depositRevision: String,
    securityDeposit: {
      type: securityDepositSchema,
    },
  },
  {
    timestamps: true,
  },
);

rentSchema.pre("validate", function () {
  if (!this.referenceID) {
    const year = new Date().getFullYear();

    this.referenceID = `REN-${year}-${nanoid(6).toUpperCase()}`;
  }
});

export const RentModel = mongoose.model("Rents", rentSchema);

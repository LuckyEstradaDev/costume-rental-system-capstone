import mongoose, {Schema} from "mongoose";
import {nanoid} from "nanoid";

const reservationSchema = new mongoose.Schema(
  {
    requested: {
      type: Boolean,
      default: false,
    },
    amount: {
      type: Number,
      min: 0,
    },
    method: {
      type: String,
    },
    status: {
      type: String,
      enum: [
        "none",
        "pending",
        "approved",
        "paid",
        "failed",
        "expired",
        "refunded",
        "forfeited",
      ],
      default: "none",
    },
    deadlineAt: {
      type: Date,
    },
    paidAt: {
      type: Date,
    },
    refundableUntil: {
      type: Date,
    },
    paymentIntentId: {
      type: String,
    },
    providerChargeCents: Number,
    demoSimulationAllowed: Boolean,
    simulatedPayment: Boolean,
    stockDeducted: {
      type: Boolean,
      default: false,
    },
  },
  {_id: false},
);

const quickPaySchema = new Schema({
  reference: {type: String, required: true},
  amount: {type: Number, required: true},
  livemode: {type: Boolean, required: true},
  checkoutId: String,
  channel: {type: String, enum: ["qrph"]},
  testPaidAt: Date,
}, {_id: false});

export const paymentSchema = new mongoose.Schema(
  {
    referenceID: {
      type: String,
      unique: true,
      required: true,
    },

    orderID: {
      // it is orderID but it can also be rents
      type: Schema.Types.ObjectId,
    },
    kind: {type: String, enum: ["damage-purchase", "late-fee"]},
    method: {
      type: String,
    },
    status: {
      type: String,
      enum: ["pending", "paid", "refunded", "failed", "cancelled"],
      default: "pending",
    },
    totalAmount: {
      type: Number,
    },
    cash: {
      type: Number,
      min: 0,
    },
    change: {
      type: Number,
      min: 0,
    },
    paidAt: {
      type: Date,
    },
    refundedAmount: {type: Number, min: 0},
    refundedAt: {
      type: Date,
    },

    paymentIntentId: {
      type: String,
    },
    providerChargeCents: Number,
    demoSimulationAllowed: Boolean,
    simulatedPayment: Boolean,
    quickPay: {type: quickPaySchema, default: undefined},
    reservation: {
      type: reservationSchema,
      default: undefined,
    },
  },
  {
    timestamps: true,
  },
);

paymentSchema.index({orderID: 1, kind: 1}, {
  unique: true,
  partialFilterExpression: {kind: {$in: ["damage-purchase", "late-fee"]}},
});

export function newPaymentReference() {
  return `PAY-${new Date().getFullYear()}-${nanoid(6).toUpperCase()}`;
}

paymentSchema.pre("validate", function () {
  if (!this.referenceID) {
    this.referenceID = newPaymentReference();
  }
});

export const PaymentModel = mongoose.model("Payment", paymentSchema);

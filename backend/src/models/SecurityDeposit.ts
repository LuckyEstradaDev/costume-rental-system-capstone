import mongoose from "mongoose";

export const securityDepositSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["Cash", "Government ID", "Non-Government ID", "Other"],
      required: true,
    },
    IDType: {
      type: String,
    },
    status: {
      type: String,
      enum: ["Pending", "Held", "Returned", "Forfeited", "Applied"],
      default: "Pending",
      required: true,
    },
    verificationStatus: {
      type: String,
      enum: ["Pending", "Verified", "Rejected"],
    },
    amount: {
      //only available for Cash type
      type: Number,
    },
    originalAmount: {type: Number, min: 0},
    appliedAmount: {type: Number, min: 0},
    returnedAmount: {type: Number, min: 0},
    dateSurrendered: {
      type: Date,
    },
    dateReturned: {
      type: Date,
    },
  },
  {
    timestamps: true,
    _id: false, // Disable _id for the subdocument
  },
);

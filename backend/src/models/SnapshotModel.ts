import mongoose from "mongoose";

export const snapshotSchema = new mongoose.Schema(
  {
    outfitId: {type: String, required: true},
    outfitReferenceID: {type: String},
    variantId: {type: String, required: true},
    size: {type: String, required: true},
    color: {type: String, required: true},
    quantity: {type: Number, required: true},
    name: {type: String, required: true},
    category: {type: String, required: true},
    branch: {type: String, enum: ["main", "stadium"]},
    imageURL: {type: String, required: true},
    price: {type: Number, required: true},
    rentalPrice: {type: Number},
    damagePurchasePriceCents: {type: Number},
    damageRentalCreditCents: {type: Number},
  },
  {_id: false, timestamps: true},
);

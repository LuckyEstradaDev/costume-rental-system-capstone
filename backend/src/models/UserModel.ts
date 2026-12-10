import mongoose from "mongoose";
import {addressSchema} from "./addressSchema.js";
import { notificationSchema } from "./NotificationSchema.js";

const userSchema = new mongoose.Schema(
  {
    firstName: {
      type: String,
      trim: true,
      required: true,
    },

    lastName: {
      type: String,
      trim: true,
      required: true,
    },

    middleName: {
      type: String,
      trim: true,
    },

    gender: {
      type: String,
      enum: ["male", "female", "other"],
    },

    profilePicture: {
      type: String,
      default: null,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    hashedPassword: {
      type: String,
      required: true,
    },
    passwordReset: {
      type: new mongoose.Schema({
        hash: {type: String, required: true},
        expiresAt: {type: Date, required: true},
        requestedAt: {type: Date, required: true},
        attempts: {type: Number, default: 0},
        verifiedTokenHash: {type: String},
      }, {_id: false}),
      select: false,
    },

    phoneNumber: {
      type: String,
      trim: true,
    },

    dateOfBirth: {
      type: Date,
    },

    age: {
      type: Number,
      min: 18,
    },

    address: {
      type: addressSchema,
      default: undefined,
    },

    deactivated: {type: Boolean, default: false},
    role: {
      type: String,
      enum: ["user", "admin", "staff", "owner"],
      default: "user",
    },

    notifications: {
      type: [notificationSchema]
    }
  },
  {
    timestamps: true,
  },
);

export const UserModel = mongoose.model("Users", userSchema);

import mongoose, {type ClientSession} from "mongoose";
import {OrderModel} from "../models/OrderModel.js";
import {OutfitModel} from "../models/OutfitModel.js";
import {PaymentModel} from "../models/PaymentModel.js";
import {UserModel} from "../models/UserModel.js";
import {entityIdentifierFilter} from "../utils/entityIdentifier.js";

export const exchangeRepo = {
  transaction: <T>(work: (session: ClientSession) => Promise<T>) => mongoose.connection.transaction(work),
  order: (id: string, session: ClientSession) => OrderModel.findOne(entityIdentifierFilter(id)).session(session),
  payment: async (orderID: mongoose.Types.ObjectId, session: ClientSession, paymentID?: mongoose.Types.ObjectId | null) =>
    (paymentID && await PaymentModel.findById(paymentID).session(session)) || PaymentModel.findOne({orderID}).session(session),
  outfit: (id: string, session: ClientSession) => OutfitModel.findById(id).session(session),
  notify: (orderId: string, reference: string, session: ClientSession) => UserModel.updateMany(
    {role: {$in: ["staff", "admin"]}},
    {$push: {notifications: {title: "Exchange requested", description: `Review the exchange for ${reference}.`, orderId,
      orderReferenceId: reference, type: "pending", unread: true}}},
    {session},
  ),
};

import type {Types} from "mongoose";
import {OrderModel} from "../models/OrderModel.js";
import {OutfitModel} from "../models/OutfitModel.js";
import {PaymentModel} from "../models/PaymentModel.js";
import {UserModel} from "../models/UserModel.js";
import {entityIdentifierFilter} from "../utils/entityIdentifier.js";

export const exchangeRepo = {
  order: (id: string) => OrderModel.findOne(entityIdentifierFilter(id)),
  payment: async (orderID: Types.ObjectId, paymentID?: Types.ObjectId | null) =>
    (paymentID && await PaymentModel.findById(paymentID)) || PaymentModel.findOne({orderID}),
  outfit: (id: string) => OutfitModel.findById(id),
  saveOrder: (order: InstanceType<typeof OrderModel>) => {
    order.$where = {updatedAt: order.updatedAt};
    order.increment();
    return order.save();
  },
  changeStock: async (
    item: {outfitId: string; variantId: string; size: string},
    change: number,
    operationId: string,
  ) => {
    const result = await OutfitModel.updateOne(
      {
        _id: item.outfitId,
        exchangeStockChanges: {$ne: operationId},
        variants: {$elemMatch: {
          _id: item.variantId,
          sizes: {$elemMatch: {size: item.size, stock: {$gte: Math.max(0, -change)}}},
        }},
      },
      {
        $inc: {"variants.$[variant].sizes.$[size].stock": change},
        $addToSet: {exchangeStockChanges: operationId},
      },
      {arrayFilters: [{"variant._id": item.variantId}, {"size.size": item.size}]},
    );
    return result.modifiedCount === 1 ||
      Boolean(await OutfitModel.exists({_id: item.outfitId, exchangeStockChanges: operationId}));
  },
  notify: (orderId: string, reference: string) => UserModel.updateMany(
    {role: {$in: ["staff", "admin"]}},
    {$push: {notifications: {title: "Exchange requested", description: `Review the exchange for ${reference}.`, orderId,
      orderReferenceId: reference, type: "pending", unread: true}}},
  ),
};

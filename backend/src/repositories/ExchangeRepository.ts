import {Types} from "mongoose";
import {OrderModel} from "../models/OrderModel.js";
import {OutfitModel} from "../models/OutfitModel.js";
import {PaymentModel} from "../models/PaymentModel.js";
import {UserModel} from "../models/UserModel.js";
import {entityIdentifierFilter} from "../utils/entityIdentifier.js";
import {OutfitRepository} from "./OutfitRepository.js";

const outfitRepo = new OutfitRepository();

export const exchangeRepo = {
  order: (id: string) => OrderModel.findOne(entityIdentifierFilter(id)),

  ordersWithPendingExchanges: () => OrderModel.find({"exchanges.status": "requested"}),

  payment: async (orderID: Types.ObjectId, paymentID?: Types.ObjectId | null) =>
    (paymentID && await PaymentModel.findById(paymentID)) ||
    PaymentModel.findOne({orderID}),

  outfit: (id: string) => OutfitModel.findById(id),

  async saveOrder(order: InstanceType<typeof OrderModel>, previousStatus: string) {
    await order.validate();

    const set: Record<string, unknown> = {
      exchanges: order.toObject().exchanges,
      status: order.status,
    };
    if (order.exchangeOriginalStockHeld !== undefined) {
      set.exchangeOriginalStockHeld = order.exchangeOriginalStockHeld;
    }

    const result = await OrderModel.updateOne(
      {_id: order._id, __v: order.__v ?? {$exists: false}, status: previousStatus},
      {
        $set: set,
        $inc: {__v: 1},
      },
    );

    return result.matchedCount === 1;
  },

  restoreHeldStock: (order: {items: {outfitId: string; variantId: string; size: string; quantity: number}[]}) =>
    outfitRepo.restoreStockFromItems(order.items as any),

  async changeStock(outfitId: string, variantId: string, size: string, delta: number) {
    const variant = new Types.ObjectId(variantId);
    const sizeFilter = delta < 0 ? {size, stock: {$gte: -delta}} : {size};

    const result = await OutfitModel.updateOne(
      {
        _id: outfitId,
        variants: {$elemMatch: {_id: variant, sizes: {$elemMatch: sizeFilter}}},
      },
      {$inc: {"variants.$[variant].sizes.$[size].stock": delta}},
      {arrayFilters: [{"variant._id": variant}, {"size.size": size}]},
    );

    return result.modifiedCount === 1;
  },

  notify: (orderId: string, reference: string) => UserModel.updateMany(
    {role: {$in: ["staff", "admin"]}},
    {
      $push: {
        notifications: {
          title: "Exchange requested",
          description: `Review the exchange for ${reference}.`,
          orderId,
          orderReferenceId: reference,
          type: "pending",
          unread: true,
        },
      },
    },
  ),
};

import {Types} from "mongoose";
import type {IOrder} from "../interfaces/IOrder.js";
import type {IOutfit} from "../interfaces/IOutfit.js";
import type {IPackageCart} from "../interfaces/IPackageCart.js";
import type {IPayment} from "../interfaces/IPayment.js";
import type {Snapshot} from "../interfaces/ISnapshot.js";
import {CartModel} from "../models/CartModel.js";
import {OrderModel} from "../models/OrderModel.js";
import {OutfitModel} from "../models/OutfitModel.js";
import {PackageCartModel} from "../models/PackageCartModel.js";
import {PaymentModel} from "../models/PaymentModel.js";
import {entityIdentifierFilter} from "../utils/entityIdentifier.js";
import {assignExchangeUnits} from "../utils/exchangeUnits.js";
import {buildReservation} from "../utils/reservation.js";

import {PaymentRepository} from "./PaymentRepository.js";

const paymentRepo = new PaymentRepository();

export class OrderRepository {
  async create(orderData: IOrder, payment: IPayment) {
    const reservation = buildReservation(payment, orderData.totalAmount);
    const order = await OrderModel.create({
      ...orderData,
      status: "pending",
      exchanges: [],
    });

    try {
      const paymentDocument = await paymentRepo.createCheckoutPayments(
        order._id, order.totalAmount, payment.method, reservation,
      );
      order.paymentID = paymentDocument._id;
      await order.save();
    } catch (error) {
      await PaymentModel.deleteMany({orderID: order._id});
      await OrderModel.deleteOne({_id: order._id});
      throw error;
    }

    return order;
  }

  async getById(id: string) {
    const order = await OrderModel.findOne(entityIdentifierFilter(id)).lean();
    if (order?.exchanges?.length) {
      const units = assignExchangeUnits(order.items, order.exchanges);
      order.exchanges.forEach((entry, index) => { entry.originalUnits = units[index] ?? []; });
    }
    return order;
  }

  async findByIdAndUpdate(id: string, updateData: Partial<IOrder>, filter: Record<string, unknown> = {}) {
    return await OrderModel.findOneAndUpdate({_id: id, ...filter}, updateData, {
      new: true,
      runValidators: true,
    });
  }

  async getByUserId(userId: string) {
    const orders = await OrderModel.find({userID: userId}).lean();
    return this.attachPayments(orders);
  }

  async getAll() {
    const orders = await OrderModel.find().lean().sort({createdAt: -1});
    return this.attachPayments(orders);
  }

  async createPackageOrder(
    orderData: IOrder,
    items: Snapshot[],
    packageData: IPackageCart,
    payment: IPayment,
    purchasedPackageIds: string[],
  ) {
    const reservation = buildReservation(payment, orderData.totalAmount);
    const order = await OrderModel.create({
      ...orderData,
      ...(reservation ? {status: "pending" as const} : {}),
    });

    try {
      const paymentDocument = await paymentRepo.createCheckoutPayments(
        order._id, order.totalAmount, payment.method, reservation,
      );
      order.paymentID = paymentDocument._id;
      await order.save();
    } catch (error) {
      await PaymentModel.deleteMany({orderID: order._id});
      await OrderModel.deleteOne({_id: order._id});
      throw error;
    }

    //remove the purchased packages from the user's package cart
    await PackageCartModel.findOneAndUpdate(
      {userId: packageData.userId},
      {$pull: {packageItems: {packageId: {$in: purchasedPackageIds}}}},
    ).exec();

    return order;
  }

  private async attachPayments<T extends {_id?: unknown; paymentID?: unknown}>(
    items: T[],
  ) {
    const paymentIds = items
      .map((item) => item.paymentID)
      .filter(Boolean)
      .map(String);
    const itemIds = items
      .map((item) => item._id)
      .filter(Boolean)
      .map(String);
    const paymentsById = await PaymentModel.find({
      _id: {$in: paymentIds},
    }).lean();
    const paymentsByOrder = await PaymentModel.find({
      orderID: {$in: itemIds},
    }).lean();
    const payments = [...paymentsById, ...paymentsByOrder];
    const paymentsByPaymentId = new Map(
      payments.map((payment) => [payment._id.toString(), payment]),
    );
    const paymentsByOrderId = new Map<string, any[]>();
    for (const payment of payments) {
      const key = payment.orderID?.toString();
      if (!key) continue;
      const group = paymentsByOrderId.get(key) ?? [];
      group.push(payment);
      paymentsByOrderId.set(key, group);
    }
    const compose = (group: any[] = []) => {
      if (group.length === 0) return null;
      if (group.length === 1) return group[0];
      const reservation = group.find((payment) => payment.reservation?.requested);
      const balance = group.find((payment) => !payment.reservation?.requested) ?? group[group.length - 1];
      if (!reservation || !balance || reservation._id.toString() === balance._id.toString()) return balance;
      const reservationAmount = Number(reservation.reservation?.amount ?? reservation.totalAmount ?? 0);
      const balanceAmount = Number(balance.totalAmount ?? 0);
      return {
        ...balance,
        totalAmount: Number((reservationAmount + balanceAmount).toFixed(2)),
        reservation: reservation.reservation,
        reservationPaymentId: reservation._id,
        balancePaymentId: balance._id,
        reservationPayment: reservation,
        balancePayment: balance,
      };
    };

    return items.map((item) => {
      const byOrder = compose(paymentsByOrderId.get(String(item._id)));
      const byId = item.paymentID ? paymentsByPaymentId.get(item.paymentID.toString()) : null;
      if (byOrder) return {...item, payment: byOrder};
      if (byId && byId.reservation?.requested) return {...item, payment: byId};
      return {...item, payment: byId ?? null};
    });
  }
}

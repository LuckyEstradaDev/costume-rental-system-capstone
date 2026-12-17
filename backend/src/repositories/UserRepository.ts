import {OrderModel} from "../models/OrderModel.js";
import {OutfitModel} from "../models/OutfitModel.js";
import type {Snapshot} from "../interfaces/ISnapshot.js";
import {PaymentModel} from "../models/PaymentModel.js";
import {RentModel} from "../models/RentModel.js";
import {UserModel} from "../models/UserModel.js";
import type {IUserInterface} from "../interfaces/IUser.js";
import type {INotification} from "../interfaces/INotification.js";
import {entityIdentifierFilter} from "../utils/entityIdentifier.js";
import {composeTransactionPayment, PaymentRepository} from "./PaymentRepository.js";
import type {ReservationSource} from "../utils/reservation.js";

function withReservationStatus<T extends {status?: string}>(record: T, payment?: ReservationSource | null) {
  const reservation = payment?.reservation;
  const awaitingPayment =
    reservation?.requested &&
    reservation.method !== "cash" &&
    (reservation.status === "pending" || reservation.status === "failed");

  return {
    ...record,
    status: record.status === "reserved" && awaitingPayment ? "pending" as const : record.status,
  };
}

function notificationDate(
  notifications: {orderId?: unknown; title?: string; createdAt?: Date}[] | undefined,
  orderId: unknown,
  title: string,
) {
  return notifications?.find(
    (notification) => String(notification.orderId) === String(orderId) &&
      notification.title === title && notification.createdAt,
  )?.createdAt;
}

const paymentRepo = new PaymentRepository();

export class UserRepository {
  //getAllUsers
  //createUser
  //getUserById

  async getRentsAndOrdersByUserId(userId: string) {
    const orders = await OrderModel.find({userID: userId}).lean();
    const rents = await RentModel.find({userID: userId}).lean();

    return this.attachPayments({orders, rents});
  }

  async hasAdminAccess(userId: string, {includeStaff = true} = {}) {
    return Boolean(
      await UserModel.exists({
        _id: userId,
        role: includeStaff ? {$in: ["admin", "staff"]} : "admin",
      }),
    );
  }

  async getAllRentsAndOrders() {
    const orders = await OrderModel.find().lean();
    const rents = await RentModel.find().lean();
    const userIds = [...orders, ...rents].map((item) => item.userID);
    const users = await UserModel.find({_id: {$in: userIds}})
      .select("firstName lastName email address")
      .lean();
    const usersById = new Map(users.map((user) => [user._id.toString(), user]));

    return {
      orders: await this.attachPaymentsToItems(
        orders.map((order) => ({
          ...order,
          user: usersById.get(order.userID.toString()),
        })),
      ),
      rents: await this.attachPaymentsToItems(
        rents.map((rent) => ({
          ...rent,
          user: usersById.get(rent.userID.toString()),
        })),
      ),
    };
  }

  async getOrderOrRentById(id: string) {
    const identifierFilter = entityIdentifierFilter(id);
    const order = await OrderModel.findOne(identifierFilter).select("+cancellationReason").lean();

    if (order) {
      const needsHistory = !order.readyAt || !order.receivedAt;
      const customer = await UserModel.findById(order.userID)
        .select(needsHistory ? "firstName lastName email address notifications" : "firstName lastName email address")
        .lean();
      const {notifications, ...user} = customer ?? {};
      const payment = await paymentRepo.findByOrderId(String(order._id), order.paymentID?.toString());

      return this.attachOutfitReferences({
        ...withReservationStatus(order, payment),
        readyAt: order.readyAt ?? notificationDate(notifications, order._id, "Order ready for pickup"),
        receivedAt: order.receivedAt ?? notificationDate(notifications, order._id, "Order received"),
        user: customer ? user : customer,
        payment,
      });
    }

    const rent = await RentModel.findOne(identifierFilter)
      .select("+cancellationReason +returnInspectionId +damageDepositSettlement +handoverInspection").lean();

    if (!rent) {
      return null;
    }

    const customer = await UserModel.findById(rent.userID)
      .select(rent.readyAt ? "firstName lastName email address" : "firstName lastName email address notifications")
      .lean();
    const {notifications, ...user} = customer ?? {};
    const payment = await paymentRepo.findByOrderId(String(rent._id), rent.paymentID?.toString());

    return this.attachOutfitReferences({
      ...withReservationStatus({...rent, handoverInspection: undefined}, payment),
      returnInspectionRequired: Boolean(rent.handoverInspection),
      readyAt: rent.readyAt ?? notificationDate(notifications, rent._id, "Rent ready for fitting"),
      user: customer ? user : customer,
      payment,
    });
  }

  async setRefundRequested(orderId: string, type: "purchase" | "rent", requested: boolean) {
    const filter = {
      _id: orderId,
      status: "cancelled",
      ...(requested ? {} : {refundRequested: {$exists: false}}),
    };
    const update = {$set: {refundRequested: requested}};

    return type === "rent"
      ? RentModel.updateOne(filter, update)
      : OrderModel.updateOne(filter, update);
  }

  async updateOrderOrRentStatus(id: string, status: string) {}

  async markPaymentCancelled(orderId: string, paymentId?: unknown) {
    const query = paymentId
      ? {$or: [{_id: paymentId}, {orderID: orderId}]}
      : {orderID: orderId};

    await PaymentModel.updateMany(
      {...query, status: "pending"},
      {$set: {status: "cancelled"}},
    );
  }

  private async attachOutfitReferences<
    T extends {items?: Snapshot[] | null},
  >(record: T): Promise<T> {
    const items = record.items ?? [];
    const outfitIds = [
      ...new Set(items.map((item) => item.outfitId).filter(Boolean)),
    ];
    const outfits = outfitIds.length
      ? await OutfitModel.find({_id: {$in: outfitIds}})
          .select("_id referenceID")
          .lean()
      : [];
    const referencesByOutfitId = new Map(
      outfits.map((outfit) => [
        outfit._id.toString(),
        outfit.referenceID ?? null,
      ]),
    );

    return {
      ...record,
      items: items.map((item) => ({
        ...item,
        outfitReferenceID:
          referencesByOutfitId.get(String(item.outfitId)) ?? null,
      })),
    } as T;
  }

  private async attachPayments(data: {orders: any[]; rents: any[]}) {
    return {
      orders: await this.attachPaymentsToItems(data.orders),
      rents: await this.attachPaymentsToItems(data.rents),
    };
  }

  private async attachPaymentsToItems<
    T extends {_id?: unknown; paymentID?: unknown; status?: string},
  >(items: T[]) {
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
    const paymentsByOrderId = new Map<string, typeof paymentsByOrder>();
    for (const payment of paymentsByOrder) {
      const orderId = String(payment.orderID);
      const group = paymentsByOrderId.get(orderId) ?? [];
      group.push(payment);
      paymentsByOrderId.set(orderId, group);
    }

    return items.map((item) => {
      const group = paymentsByOrderId.get(String(item._id)) ?? [];
      const paymentId = item.paymentID?.toString();
      const linked = paymentId ? paymentsByPaymentId.get(paymentId) : undefined;
      const payment = composeTransactionPayment(linked && !group.some((entry) => String(entry._id) === paymentId)
        ? [...group, linked]
        : group, paymentId);
      return {...withReservationStatus(item, payment), payment};
    });
  }

  async updateUserById(id: string, updateData: Partial<IUserInterface>) {
    return await UserModel.findByIdAndUpdate(
      id,
      {$set: updateData},
      {
        new: true,
        runValidators: true,
      },
    );
  }

  async pushNotificationByUserId(id: string, notification: INotification) {
    return await UserModel.findByIdAndUpdate(id, {
      $push: {
        notifications: notification,
      },
    });
  }

  async markNotificationAsRead(userId: string, notificationId: string) {
    return await UserModel.updateOne(
      {_id: userId, "notifications._id": notificationId},
      {$set: {"notifications.$.unread": false}},
    );
  }
}

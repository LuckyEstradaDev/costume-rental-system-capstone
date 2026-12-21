import {Types} from "mongoose";
import type {IPayment, IReservation} from "../interfaces/IPayment.js";
import {OrderModel} from "../models/OrderModel.js";
import {PaymentModel} from "../models/PaymentModel.js";
import {RentModel} from "../models/RentModel.js";
import {UserModel} from "../models/UserModel.js";
import {HTTPError} from "../utils/HttpError.js";
import {PAYMONGO_CHARGE_CENTS} from "../utils/paymongo.js";
import {RESERVATION_WINDOW_HOURS} from "../utils/reservation.js";
import {exchangeItemKey, exchangeReference} from "../utils/exchangeReference.js";

type PaymentRecord = NonNullable<Awaited<ReturnType<PaymentRepository["findById"]>>>;

export function composeTransactionPayment(payments: PaymentRecord[], paymentId?: string) {
  payments = payments.filter((payment) => payment.kind !== "late-fee" && payment.kind !== "damage-purchase");
  const linked = payments.find((payment) => String(payment._id) === paymentId);
  const reservation = payments.find((payment) => payment.reservation?.requested);
  const balance = linked && !linked.reservation?.requested
    ? linked
    : payments.find((payment) => !payment.reservation?.requested);

  if (!reservation || !balance) return linked ?? payments[0] ?? null;

  return {
    ...balance,
    ...(reservation.reservation?.status === "refunded" ? {
      status: "refunded" as const,
      refundedAt: reservation.refundedAt,
      refundedAmount: reservation.refundedAmount,
    } : {}),
    reservation: reservation.reservation ?? null,
    reservationPaymentId: reservation._id,
    balancePaymentId: balance._id,
  };
}

export class PaymentRepository {
  async createCheckoutPayments(
    orderID: Types.ObjectId,
    totalAmount: number,
    method: string,
    reservation?: IReservation,
  ) {
    const reservationMethod = reservation?.method ?? method;
    if (!["cash", "qrph", "online"].includes(method) ||
      (reservation && !["cash", "qrph", "online"].includes(reservationMethod))) {
      throw new HTTPError("Only cash and QR Ph payments are available.", 400);
    }
    const reservationAmount = reservation?.amount ?? 0;
    if (reservation) {
      await PaymentModel.create({
        orderID,
        totalAmount: reservationAmount,
        status: "pending",
        method: reservation.method ?? method,
        reservation,
      });
    }

    return PaymentModel.create({
      orderID,
      totalAmount: reservation ? Math.round((totalAmount - reservationAmount) * 100) / 100 : totalAmount,
      status: "pending",
      method,
    });
  }

  async createPayment(data: IPayment) {
    try {
      const payment = await PaymentModel.create(data);
      if (!payment) {
        throw new HTTPError("Failed to create payment", 500);
      }
      return payment;
    } catch (error) {
      if (error instanceof HTTPError) {
        throw error;
      }
      throw new HTTPError(`Payment creation error: ${error instanceof Error ? error.message : "Unknown error"}`, 500);
    }
  }

  async findById(id: string) {
    const payment = await PaymentModel.findById(id).lean();
    return payment;
  }

  async markSimulatedPayment(paymentId: string, intentId: string) {
    return PaymentModel.findOneAndUpdate(
      {_id: paymentId, paymentIntentId: intentId, method: "qrph", providerChargeCents: PAYMONGO_CHARGE_CENTS,
        demoSimulationAllowed: true, status: {$in: ["pending", "failed"]}},
      {$set: {status: "paid", paidAt: new Date(), simulatedPayment: true}},
      {new: true},
    );
  }

  async findPaymentsByOrderId(orderId: string) {
    return PaymentModel.find({orderID: orderId}).sort({createdAt: 1, _id: 1}).lean();
  }

  async findReservationPaymentByOrderId(orderId: string) {
    return PaymentModel.findOne({orderID: orderId, "reservation.requested": true}).lean();
  }

  async findBalancePaymentByOrderId(orderId: string) {
    const payment = await PaymentModel.findOne({
      orderID: orderId,
      kind: {$nin: ["late-fee", "damage-purchase"]},
      $or: [{"reservation.requested": {$ne: true}}, {reservation: {$exists: false}}],
    }).sort({createdAt: -1, _id: -1}).lean();
    return payment;
  }

  async findByOrderId(orderId: string, paymentId?: string) {
    const payments = await this.findPaymentsByOrderId(orderId);
    if (paymentId && !payments.some((payment) => String(payment._id) === paymentId)) {
      const linked = await this.findById(paymentId);
      if (linked) payments.push(linked);
    }
    return composeTransactionPayment(payments, paymentId);
  }

  async updatePayment(id: string, data: Partial<IPayment>) {
    try {
      const payment = await PaymentModel.findOneAndUpdate(
        {_id: id, status: "pending", $or: [
          {"reservation.requested": {$ne: true}},
          {"reservation.method": {$ne: "cash"}},
          {"reservation.status": "paid"},
          {$expr: {$gt: [
            {$ifNull: ["$reservation.deadlineAt", {$add: ["$createdAt", RESERVATION_WINDOW_HOURS * 60 * 60 * 1000]}]},
            new Date(),
          ]}},
        ]},
        {$set: data},
        {
          new: true,
          runValidators: true,
        },
      );

      if (!payment) {
        throw new HTTPError("Payment is no longer pending or its reservation deadline has passed.", 409);
      }

      return payment;
    } catch (error) {
      if (error instanceof HTTPError) {
        throw error;
      }
      throw new HTTPError(`Payment update error: ${error instanceof Error ? error.message : "Unknown error"}`, 500);
    }
  }

  async getAllPayments(includeExchangeSettlements = false) {
    const payments = await PaymentModel.find().sort({paidAt: -1}).lean();

    // A payment stores no payer. Its `orderID` points at either an order or a
    // rent, and those hold only `userID`, never the name. Resolve the chain in
    // three batched lookups rather than one query per payment.
    const transactionIds = payments.map((payment) => payment.orderID).filter((id): id is Types.ObjectId => Boolean(id));

    const [orders, rents] = await Promise.all([
      OrderModel.find(includeExchangeSettlements
        ? {$or: [
          {_id: {$in: transactionIds}},
          {exchanges: {$elemMatch: {status: "exchanged", settlementCents: {$exists: true, $ne: 0}}}},
        ]}
        : {_id: {$in: transactionIds}})
        .select(includeExchangeSettlements ? "userID referenceID totalAmount exchanges" : "userID referenceID totalAmount")
        .lean(),
      RentModel.find({_id: {$in: transactionIds}})
        .select("userID referenceID totalAmount")
        .lean(),
    ]);

    const transactions = new Map([...orders, ...rents].map((record) => [String(record._id), record]));
    const users = await UserModel.find({
      _id: {$in: [...new Set([...transactions.values()].map((record) => String(record.userID)))]},
    }).select("firstName lastName email").lean();
    const usersById = new Map(users.map((user) => [String(user._id), user]));
    const reservations = new Map(payments.filter((payment) => payment.reservation?.requested)
      .map((payment) => [String(payment.orderID), payment]));
    const balanceOrderIds = new Set(payments.filter((payment) => !payment.reservation?.requested &&
      payment.kind !== "late-fee" && payment.kind !== "damage-purchase")
      .map((payment) => String(payment.orderID)));

    const paymentRecords = payments.map((payment) => {
      const orderId = String(payment.orderID);
      const transaction = transactions.get(orderId);
      const reservation = reservations.get(orderId)?.reservation;
      const isSplit = payment.kind !== "late-fee" && payment.kind !== "damage-purchase" &&
        Boolean(reservation && balanceOrderIds.has(orderId));
      const isReservation = isSplit && payment.reservation?.requested;
      const amount = isReservation ? reservation?.amount : payment.totalAmount;
      const balanceWasOverwritten = isSplit && !isReservation && transaction &&
        amount === transaction.totalAmount && reservation?.amount !== undefined;

      return {
        ...payment,
        ...(isSplit ? {kind: isReservation ? "reservation" as const : "balance" as const} : {}),
        totalAmount: balanceWasOverwritten
          ? Math.round((transaction.totalAmount - (reservation?.amount ?? 0)) * 100) / 100
          : amount,
        ...(isReservation ? {
          method: reservation?.method ?? payment.method,
          paidAt: reservation?.paidAt ?? payment.paidAt,
          status: reservation?.status === "paid" || reservation?.status === "forfeited"
            ? "paid" as const
            : reservation?.status === "failed" && payment.status === "pending"
              ? "failed" as const
              : payment.status,
        } : {}),
        orderReferenceID: transaction?.referenceID,
        user: transaction ? (usersById.get(String(transaction.userID)) ?? null) : null,
      };
    });

    if (!includeExchangeSettlements) return paymentRecords;

    const exchangeRecords = orders.flatMap((order) => {
      const groups = new Map<string, {referenceID: string; cents: number; quantity: number; reviewedAt: Date}>();
      for (const entry of order.exchanges ?? []) {
        const {settlementCents, reviewedAt, replacement} = entry;
        if (entry.status !== "exchanged" || !reviewedAt || typeof settlementCents !== "number" ||
            !Number.isSafeInteger(settlementCents) || settlementCents === 0) continue;

        const key = entry.referenceID ?? JSON.stringify([
          exchangeItemKey(entry.itemIndex, replacement), reviewedAt.getTime(), Math.sign(settlementCents),
        ]);
        const group = groups.get(key);
        if (group) {
          group.cents += settlementCents;
          group.quantity += replacement.quantity;
        } else {
          groups.set(key, {
            referenceID: entry.referenceID ?? exchangeReference(String(entry._id)),
            cents: settlementCents,
            quantity: replacement.quantity,
            reviewedAt,
          });
        }
      }

      return [...groups.values()].map(({referenceID, cents, quantity, reviewedAt}) => {
        const returned = cents < 0;
        return {
          _id: referenceID,
          referenceID,
          orderID: order._id,
          orderReferenceID: order.referenceID,
          kind: returned ? "exchange-return" : "exchange-collection",
          status: returned ? "refunded" : "paid",
          totalAmount: cents / 100,
          quantity,
          createdAt: reviewedAt,
          ...(returned ? {refundedAt: reviewedAt} : {paidAt: reviewedAt}),
          user: usersById.get(order.userID.toString()) ?? null,
        };
      });
    });

    const time = (value: {paidAt?: Date | null; refundedAt?: Date | null; createdAt?: Date | null}) =>
      (value.paidAt ?? value.refundedAt ?? value.createdAt)?.getTime() ?? 0;
    return [...paymentRecords, ...exchangeRecords].sort((left, right) => time(right as any) - time(left as any));
  }

  async markOrderOrRentPaymentRefunded(
    paymentId: string,
    updatedAt: Date | undefined,
    refundReservation: boolean,
    refundedAmount: number,
  ) {
    return PaymentModel.updateOne(
      {
        _id: paymentId,
        status: {$ne: "refunded"},
        updatedAt: updatedAt ?? {$exists: false},
      },
      {
        $set: {
          status: "refunded",
          refundedAt: new Date(),
          refundedAmount,
          ...(refundReservation ? {"reservation.status": "refunded"} : {}),
        },
      },
      {runValidators: true},
    );
  }
}

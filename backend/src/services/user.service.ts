import {depositsInCustody} from "../utils/rentalDeposits.js";
import type {IPayment} from "../interfaces/IPayment.js";
import {UserRepository} from "../repositories/UserRepository.js";
import {OrderRepository} from "../repositories/OrderRepository.js";
import {PaymentRepository} from "../repositories/PaymentRepository.js";
import {RentRepository} from "../repositories/RentRepository.js";
import type {RentStatus} from "../interfaces/IRent.js";
import type {OrderStatus} from "../interfaces/IOrder.js";
import {OutfitRepository} from "../repositories/OutfitRepository.js";
import {NotificationRepository} from "../repositories/NotificationRepository.js";
import {notificationBuilder} from "../utils/notificationBuilder.js";
import {assertValidStatusTransition} from "../utils/orderStatus.js";
import {getRefundableAmount, getReservationFeeRefundDeadline} from "../utils/refundAmount.js";
import {HTTPError} from "../utils/HttpError.js";
import {PaymentModel} from "../models/PaymentModel.js";
import {
  calculateReservationAmount,
  getRemainingBalance,
  isCashReservationApproved,
  isReservationPaid,
  isReservationRequested,
  isWithinReservationRefundWindow,
} from "../utils/reservation.js";
import type {ReservationSource} from "../utils/reservation.js";
import {approveCashReservation} from "./reservation.service.js";
import {
  changeDamageTransaction, getDamageTransaction, getUnaffectedReservationItems, updateDamageStock,
} from "../repositories/DamageRepository.js";

const isOrderStatus = (value: string): value is OrderStatus =>
  value === "pending" ||
  value === "reserved" ||
  value === "ready" ||
  value === "received" ||
  value === "cancelled";

const isRentStatus = (value: string): value is RentStatus =>
  value === "pending" ||
  value === "reserved" ||
  value === "ready" ||
  value === "active" ||
  value === "overdue" ||
  value === "returned" ||
  value === "cancelled";

const userRepo = new UserRepository();
const orderRepo = new OrderRepository();
const paymentRepo = new PaymentRepository();
const rentRepo = new RentRepository();
const outfitRepo = new OutfitRepository();
const notifRepo = new NotificationRepository();

const applyCancellationToPayment = async (
  payment: ReservationSource | null,
  transactionId: string,
) => {
  if (!isReservationRequested(payment)) {
    await PaymentModel.updateMany({orderID: transactionId, status: {$in: ["pending", "failed"]}}, {$set: {status: "cancelled"}});
    return;
  }

  const reservationSet: Record<string, unknown> = {};
  if (isReservationPaid(payment) && !isWithinReservationRefundWindow(payment)) {
    reservationSet["reservation.status"] = "forfeited";
  }
  if (payment?.reservation?.stockDeducted) {
    reservationSet["reservation.stockDeducted"] = false;
  }

  if (Object.keys(reservationSet).length > 0) {
    await PaymentModel.updateMany(
      {orderID: transactionId, "reservation.requested": true, status: {$ne: "refunded"}},
      {$set: reservationSet},
    );
  }

  await PaymentModel.updateMany({orderID: transactionId, status: {$in: ["pending", "failed"]}}, {$set: {status: "cancelled"}});
};

export const getAllRentsAndOrdersService = async () => {
  return userRepo.getAllRentsAndOrders();
};

export const getRentsAndOrdersByUserIdService = async (userId: string) => {
  return userRepo.getRentsAndOrdersByUserId(userId);
};

export const getOrderOrRentByIdService = async (id: string) => {
  return userRepo.getOrderOrRentById(id);
};

type OrderDetails = NonNullable<Awaited<ReturnType<typeof getOrderOrRentByIdService>>>;

export const getOrderRefundRequested = async (order: OrderDetails) =>
  order.refundRequested ??
  (order.status === "cancelled" &&
    await notifRepo.hasRefundRequest(order._id.toString()));

type RefundEligibility =
  | "eligible"
  | "requested"
  | "refunded"
  | "reservation-window-expired"
  | "no-refundable-payment";

export const getRefundRequestDetails = (
  order: OrderDetails,
  refundRequested: boolean,
) => {
  if (order.status !== "cancelled") return undefined;

  const now = new Date();
  const amount = getRefundableAmount(order.payment, order.totalAmount, now);
  const reservationRefundDeadline = getReservationFeeRefundDeadline(order.payment);
  let eligibility: RefundEligibility = "no-refundable-payment";
  if (order.payment?.status === "refunded") {
    eligibility = "refunded";
  } else if (reservationRefundDeadline && now >= reservationRefundDeadline) {
    eligibility = "reservation-window-expired";
  } else if (refundRequested) {
    eligibility = "requested";
  } else if (amount > 0) {
    eligibility = "eligible";
  }

  return {amount, eligibility, requested: refundRequested, reservationRefundDeadline};
};

export const requestOrderRefundService = async (id: string, userId: string) => {
  const order = await getOrderOrRentByIdService(id);
  if (!order || String(order.userID) !== userId) {
    throw new HTTPError("Order not found.", 404);
  }

  const refund = getRefundRequestDetails(order, await getOrderRefundRequested(order));
  if (!refund) {
    throw new HTTPError("Cancel the order before requesting a refund.", 409);
  }

  const {amount, eligibility} = refund;
  const refundRequest = {
    amount,
    eligibility: "requested" as const,
    requested: true,
    refundRequested: true,
  };
  if (eligibility === "requested") return refundRequest;
  if (eligibility === "refunded") {
    throw new HTTPError("This order's payment has already been refunded.", 409);
  }
  if (eligibility === "reservation-window-expired") {
    throw new HTTPError("The five-day reservation refund window has ended.", 409);
  }
  if (eligibility !== "eligible") {
    throw new HTTPError("This order has no refundable payment.", 409);
  }

  const orderId = order._id.toString();
  if (order.refundRequested === undefined) {
    await userRepo.setRefundRequested(orderId, order.type, false);
  }

  const formattedAmount = new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(amount);
  const result = await notifRepo.notifyAdminsAndStaffOfRefundRequest(
    orderId,
    order.referenceID,
    `Order ${order.referenceID} has a refund request for ${formattedAmount}.`,
  );
  if (!result.matchedCount && !(await notifRepo.hasRefundRequest(orderId))) {
    throw new HTTPError("Unable to notify admins or staff. Please try again later.", 503);
  }

  const saved = await userRepo.setRefundRequested(orderId, order.type, true);
  if (!saved.matchedCount) {
    throw new HTTPError("Unable to save the refund request.", 409);
  }

  return refundRequest;
};

export const hasAdminAccessService = async (userId: string, options?: {includeStaff?: boolean}) => {
  return userRepo.hasAdminAccess(userId, options);
};

async function cancelDamagedReservation(
  transaction: NonNullable<Awaited<ReturnType<typeof getDamageTransaction>>>,
  payment: ReservationSource | null,
  options?: {staff?: boolean; reason?: unknown},
) {
  if (!options?.staff) throw new HTTPError("Staff must cancel this damaged reservation.", 403);
  const reason = typeof options.reason === "string" ? options.reason.trim() : "";
  if (!reason || reason.length > 1000) throw new HTTPError("Enter a cancellation reason.", 400);
  if (transaction.reservationDamage?.some((entry) => entry.state === "checking")) {
    throw new HTTPError("Finish the damage report before cancelling this reservation.", 409);
  }

  const {_id, type, status} = transaction;
  const key = String(_id);
  const claim = await changeDamageTransaction(type, {
    _id, status,
    "reservationDamage.state": {$ne: "checking"},
    $or: [{cancellationReason: null}, {cancellationReason: reason}],
  }, {$set: {cancellationReason: reason}});
  if (!claim.matchedCount) throw new HTTPError("The reservation changed. Refresh and try again.", 409);

  for (const {item, itemIndex, quantity} of getUnaffectedReservationItems(transaction.items, transaction.reservationDamage)) {
    const result = await updateDamageStock({
      outfitId: item.outfitId, variantId: item.variantId, size: item.size, delta: quantity,
    }, `damage-cancellation:${key}:${itemIndex}`);
    if (result !== "moved") throw new HTTPError("Unable to restore the unaffected stock. Retry cancellation.", 409);
  }
  await applyCancellationToPayment(payment, key);
  const updated = await changeDamageTransaction(type, {_id, status, cancellationReason: reason}, {
    $set: {status: "cancelled", cancelledAt: new Date(), cancelledFrom: status},
  });
  if (updated.modifiedCount) {
    await notifRepo.create(String(transaction.userID), notificationBuilder(
      type === "rent" ? "cancelled-rent" : "cancelled-purchase", transaction.referenceID, key,
    ));
  }
  return getOrderOrRentByIdService(key);
}

export const updateOrderOrRentStatusService = async (
  id: string,
  status: OrderStatus | RentStatus,
  options?: {staff?: boolean; reason?: unknown},
) => {
  const existingRecord = await getOrderOrRentByIdService(id);

  if (!existingRecord) {
    return null;
  }

  const inspection = await getDamageTransaction(id);
  if (!inspection) return null;
  if (inspection.type === "purchase" && inspection.damagePenaltyRentId) {
    throw new HTTPError("Manage this damage penalty purchase from the original rental.", 409);
  }
  if (inspection.reservationDamage?.length) {
    if (status !== "cancelled") {
      throw new HTTPError("This reservation is blocked by inventory damage.", 409);
    }
    if (inspection.status === "cancelled" && inspection.cancellationReason && options?.staff) return existingRecord;
    assertValidStatusTransition(existingRecord, status);
    return cancelDamagedReservation(inspection, existingRecord.payment ?? null, options);
  }
  if ((status === "received" || status === "active") && !inspection.handoverInspection) {
    throw new HTTPError("Record handover photos for every garment first.", 409);
  }
  if ("returnInspectionId" in inspection && inspection.returnInspectionId &&
      (status === "returned" || status === "cancelled")) {
    throw new HTTPError("Finish the existing rental return inspection.", 409);
  }
  if (inspection.type === "rent" && status === "cancelled" && inspection.handoverInspection &&
      (inspection.status === "active" || inspection.status === "overdue")) {
    throw new HTTPError("Use the garment inspection to return this rental.", 409);
  }
  if (status === "returned" && (inspection.handoverInspection || (inspection.type === "rent" && inspection.rentalPenaltyPolicy) ||
      ("securityDeposit" in inspection && depositsInCustody(inspection).length > 0))) {
    throw new HTTPError("Use the garment inspection to mark this rental returned.", 409);
  }

  assertValidStatusTransition(existingRecord, status);

  const order = await orderRepo.getById(id);

  if (order) {
    if (!isOrderStatus(status)) {
      throw new HTTPError("Invalid purchase status.", 400);
    }

    const payment = await paymentRepo.findByOrderId(order._id.toString());
    const reservationPayment = await paymentRepo.findReservationPaymentByOrderId(order._id.toString());

    if (status === "reserved" && reservationPayment?._id) {
      await approveCashReservation(
        reservationPayment._id.toString(),
        order.items,
        reservationPayment.reservation?.amount ?? payment?.reservation?.amount ?? calculateReservationAmount(order.totalAmount),
      );
    }

    const stockWasDeducted = order.status === "received" || Boolean(payment?.reservation?.stockDeducted);
    const keepStockForExchange = stockWasDeducted && payment?.status !== "refunded" &&
      (payment?.status === "paid" || Boolean(payment?.paidAt));
    const updateData: {
      status: OrderStatus;
      readyAt?: Date;
      receivedAt?: Date;
      cancelledAt?: Date;
      cancelledFrom?: OrderStatus;
      exchangeOriginalStockHeld?: boolean;
    } = {
      status,
      ...(status === "ready" ? {readyAt: new Date()} : {}),
      ...(status === "received" ? {receivedAt: new Date()} : {}),
      ...(status === "cancelled"
        ? {cancelledAt: new Date(), cancelledFrom: order.status}
        : {}),
      ...(status === "cancelled" && order.status !== "cancelled"
        ? {exchangeOriginalStockHeld: keepStockForExchange}
        : {}),
    };

    const updatedOrder = await orderRepo.findByIdAndUpdate(
      order._id.toString(),
      updateData,
      {status: order.status, "reservationDamage.0": {$exists: false}},
    );
    if (!updatedOrder) throw new HTTPError("The order changed. Refresh and try again.", 409);

    if (status === "cancelled") {
      if (isReservationRequested(payment)) {
        await applyCancellationToPayment(payment, order._id.toString());
      } else if (payment?.status !== "paid") {
        await userRepo.markPaymentCancelled(
          order._id.toString(),
          order.paymentID,
        );
      }

      if (order.status !== "cancelled" && stockWasDeducted && !keepStockForExchange) {
        await outfitRepo.restoreStockFromItems(order.items);
      }

      notifRepo.create(
        order.userID.toString(),
        notificationBuilder(
          "cancelled-purchase",
          order.referenceID,
          order._id.toString(),
        ),
      );
    } else if (status === "ready") {
      notifRepo.create(
        order.userID.toString(),
        notificationBuilder(
          "ready-purchase",
          order.referenceID,
          order._id.toString(),
        ),
      );
    } else if (status === "received") {
      if (!payment?.reservation?.stockDeducted) {
        await outfitRepo.deductStockFromItems(order.items);
      }

      notifRepo.create(
        order.userID.toString(),
        notificationBuilder(
          "received-purchase",
          order.referenceID,
          order._id.toString(),
        ),
      );
    }

    return updatedOrder;
  }

  const rent = await rentRepo.getById(id);

  if (!rent) {
    return null;
  }

  if (!isRentStatus(status)) {
    throw new HTTPError("Invalid rent status.", 400);
  }

  const payment = await paymentRepo.findByOrderId(rent._id.toString());
  const reservationPayment = await paymentRepo.findReservationPaymentByOrderId(rent._id.toString());

  if (status === "reserved" && reservationPayment?._id) {
    await approveCashReservation(
      reservationPayment._id.toString(),
      rent.items,
      reservationPayment.reservation?.amount ?? payment?.reservation?.amount ?? calculateReservationAmount(rent.totalAmount),
    );
  }

  const updateData: {
    status: RentStatus;
    readyAt?: Date;
    cancelledAt?: Date;
    cancelledFrom?: RentStatus;
    pickupTime?: Date;
    returnTime?: Date;
    duedate?: Date;
  } = {
    status,
    ...(status === "ready" ? {readyAt: new Date()} : {}),
    ...(status === "cancelled"
      ? {cancelledAt: new Date(), cancelledFrom: rent.status}
      : {}),
  };

  if (status === "active" && !rent.pickupTime) updateData.pickupTime = new Date();
  if (status === "returned" && !rent.returnTime) updateData.returnTime = new Date();
  const deductAtPickup = status === "active" && !payment?.reservation?.stockDeducted;
  if (deductAtPickup) await outfitRepo.deductStockFromItems(rent.items);

  const updatedRent = await rentRepo.findByIdAndUpdate(String(rent._id), updateData, {
    status: rent.status, returnInspectionId: null, "reservationDamage.0": {$exists: false},
    ...(status === "returned" ? {depositRevision: rent.depositRevision ?? null} : {}),
  });
  if (!updatedRent) {
    if (deductAtPickup) await outfitRepo.restoreStockFromItems(rent.items);
    throw new HTTPError("The rental changed. Refresh and try again.", 409);
  }

  if (status === "ready") {
    notifRepo.create(
      rent.userID.toString(),
      notificationBuilder("ready-rent", rent.referenceID, rent._id.toString()),
    );
  }

  if (status === "returned" && !rent.returnTime) {
    notifRepo.create(
      rent.userID.toString(),
      notificationBuilder(
        "returned-rent",
        rent.referenceID,
        rent._id.toString(),
      ),
    );
  }

  if (
    (status === "returned" || status === "cancelled") &&
    rent.status !== "returned" &&
    rent.status !== "cancelled"
  ) {
    if (status === "cancelled") {
      if (isReservationRequested(payment)) {
        await applyCancellationToPayment(payment, rent._id.toString());
      } else if (payment?.status !== "paid") {
        await userRepo.markPaymentCancelled(rent._id.toString(), rent.paymentID);
      }
    }

    if (
      rent.status === "active" ||
      rent.status === "overdue" ||
      payment?.reservation?.stockDeducted
    ) {
      await outfitRepo.restoreStockFromItems(rent.items);
    }
  }

  return updatedRent;
};

export const markNotificationReadService = async (
  userId: string,
  notificationId: string,
) => {
  return userRepo.markNotificationAsRead(userId, notificationId);
};

export const markOrderOrRentPaymentPaidService = async (
  id: string,
  cash?: number,
) => {
  const order = await orderRepo.getById(id);

  if (order) {
    if (order.status === "cancelled") {
      throw new Error("Cannot mark payment as paid for a cancelled order.");
    }

    const payment =
      await paymentRepo.findByOrderId(order._id.toString(), order.paymentID?.toString());

    if (isReservationRequested(payment) && !isReservationPaid(payment) && !isCashReservationApproved(payment)) {
      throw new HTTPError(
        "Reservation payment must be paid before final payment.",
        409,
      );
    }

    const updateData: Partial<IPayment> = {
      paidAt: new Date(),
      status: "paid",
    };

    if (cash !== undefined) {
      updateData.cash = cash;
      const amountDue = getRemainingBalance(payment, order.totalAmount);
      if (cash < amountDue) throw new HTTPError("Cash amount must be at least the remaining balance.", 400);
      updateData.change = Math.round((cash - amountDue) * 100) / 100;
    }

    if (!payment) throw new HTTPError("Payment not found.", 404);
    await paymentRepo.updatePayment(String(payment._id), updateData);

    notifRepo.create(
      order.userID.toString(),
      notificationBuilder(
        "paid-order",
        order.referenceID,
        order._id.toString(),
      ),
    );

    return userRepo.getOrderOrRentById(order._id.toString());
  }

  const rent = await rentRepo.getById(id);

  if (!rent) {
    return null;
  }

  if (rent.status === "cancelled") {
    throw new Error("Cannot mark payment as paid for a cancelled rent.");
  }

  if (!rent.securityDeposit) {
    throw new HTTPError(
      "A security deposit must be recorded before payment can be marked as paid.",
      409,
    );
  }

  const payment =
    await paymentRepo.findByOrderId(rent._id.toString(), rent.paymentID?.toString());

  if (isReservationRequested(payment) && !isReservationPaid(payment) && !isCashReservationApproved(payment)) {
    throw new HTTPError(
      "Reservation payment must be paid before final payment.",
      409,
    );
  }

  const updateData: Partial<IPayment> = {
    paidAt: new Date(),
    status: "paid",
  };

  if (cash !== undefined) {
    updateData.cash = cash;
    const amountDue = getRemainingBalance(payment, rent.totalAmount);
    if (cash < amountDue) throw new HTTPError("Cash amount must be at least the remaining balance.", 400);
    updateData.change = Math.round((cash - amountDue) * 100) / 100;
  }

  if (!payment) throw new HTTPError("Payment not found.", 404);
  await paymentRepo.updatePayment(String(payment._id), updateData);

  return userRepo.getOrderOrRentById(rent._id.toString());
};

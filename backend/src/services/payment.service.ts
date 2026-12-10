import type {IPayment} from "../interfaces/IPayment.js";
import {OrderModel} from "../models/OrderModel.js";
import {RentModel} from "../models/RentModel.js";
import {PaymentRepository} from "../repositories/PaymentRepository.js";
import {HTTPError} from "../utils/HttpError.js";
import {canRefundReservationFee, getRefundableAmount} from "../utils/refundAmount.js";
import {getOrderOrRentByIdService} from "./user.service.js";
import {
  getRemainingBalance,
  hasReservationExpired,
  isCashReservationApproved,
  isReservationPaid,
  isReservationRequested,
} from "../utils/reservation.js";

const paymentRepo = new PaymentRepository();

type MarkPaidPayment = {
  createdAt?: Date;
  status?: string | null;
  method?: string | null;
  reservation?: {
    requested?: boolean;
    status?: string | null;
    amount?: number | null;
    method?: string | null;
    deadlineAt?: Date | null;
  } | null | undefined;
};

const assertPaymentCanBeMarkedPaid = (
  payment: MarkPaidPayment | null,
  linkedStatus: string | undefined,
  totalAmount: number,
  cash?: number,
) => {
  if (!payment) {
    throw new HTTPError("Payment not found for the given orderID", 404);
  }

  if (payment.status !== "pending") {
    throw new HTTPError("Only pending payments can be marked as paid.", 409);
  }
  if (payment.reservation?.requested && payment.reservation.method === "cash" &&
    payment.reservation.status !== "paid" && hasReservationExpired(payment)) {
    throw new HTTPError("This cash reservation has expired. Create a new reservation.", 409);
  }

  if (
    payment.reservation?.requested &&
    payment.reservation.status !== "paid" &&
    !(payment.reservation.method === "cash" && payment.reservation.status === "approved")
  ) {
    throw new HTTPError(
      "Reservation payment must be paid before final payment.",
      409,
    );
  }

  if (payment.method === "cash" && linkedStatus !== "ready") {
    throw new HTTPError(
      "Cash payments can only be marked as paid when the order is ready for pickup.",
      409,
    );
  }

  if (payment.method === "cash" && cash === undefined) {
    throw new HTTPError("Cash amount is required for cash payments.", 400);
  }

  const amountDue = getRemainingBalance(payment, totalAmount);

  if (cash !== undefined && cash < amountDue) {
    throw new HTTPError("Cash amount must be at least the remaining balance.", 400);
  }
};

export const createPaymentService = async (data: IPayment) => {
  return paymentRepo.createPayment(data);
};

export const updatePaymentService = async (data: IPayment) => {
  const order = await OrderModel.findById(data.orderID);
  const rent = await RentModel.findById(data.orderID);

  if (order) {
    if (!order.paymentID) {
      throw new Error("Payment not found for the given orderID");
    }

    if (order.status === "cancelled") {
      throw new Error("Cannot mark payment as paid for a cancelled order.");
    }

    const existingPayment = await paymentRepo.findByOrderId(order._id.toString(), order.paymentID.toString());
    const amountDue = getRemainingBalance(existingPayment, order.totalAmount);

    assertPaymentCanBeMarkedPaid(
      existingPayment,
      order.status,
      order.totalAmount,
      data.cash,
    );

    const updateData = {
      orderID: order._id,
      method: data.method,
      totalAmount: existingPayment && "balancePaymentId" in existingPayment ? amountDue : order.totalAmount,
      status: "paid" as const,
      paidAt: new Date(),
      ...(data.cash === undefined
        ? {}
        : {cash: data.cash, change: data.cash - amountDue}),
    };

    const payment = await paymentRepo.updatePayment(
      order.paymentID.toString(),
      updateData,
    );

    if (!payment) {
      throw new Error("Payment not found for the given orderID");
    }

    order.paymentID = payment._id;
    await order.save();
    return payment;
  } else if (rent) {
    if (!rent.paymentID) {
      throw new Error("Payment not found for the given orderID");
    }

    if (rent.status === "cancelled") {
      throw new Error("Cannot mark payment as paid for a cancelled rent.");
    }

    const existingPayment = await paymentRepo.findByOrderId(rent._id.toString(), rent.paymentID.toString());
    const amountDue = getRemainingBalance(existingPayment, rent.totalAmount);

    assertPaymentCanBeMarkedPaid(
      existingPayment,
      rent.status,
      rent.totalAmount,
      data.cash,
    );

    const updateData = {
      orderID: rent._id,
      method: data.method,
      totalAmount: existingPayment && "balancePaymentId" in existingPayment ? amountDue : rent.totalAmount,
      status: "paid" as const,
      paidAt: new Date(),
      ...(data.cash === undefined
        ? {}
        : {cash: data.cash, change: data.cash - amountDue}),
    };

    const payment = await paymentRepo.updatePayment(
      rent.paymentID.toString(),
      updateData,
    );

    if (!payment) {
      throw new Error("Payment not found for the given orderID");
    }

    rent.paymentID = payment._id;
    await rent.save();
    return payment;
  } else {
    throw new Error("Order or Rent not found for the given orderID");
  }
};

export const getAllPaymentsService = async (includeExchangeSettlements = false) => {
  return await paymentRepo.getAllPayments(includeExchangeSettlements);
};

export const markOrderOrRentPaymentRefundedService = async (id: string) => {
  const order = await getOrderOrRentByIdService(id);
  if (!order?.payment) {
    throw new HTTPError("Payment not found for this order.", 404);
  }
  if (order.status !== "cancelled") {
    throw new HTTPError("Cancel the order before recording a refund.", 409);
  }

  const payment = order.payment;
  const now = new Date();
  const refundedAmount = getRefundableAmount(payment, order.totalAmount, now);
  if (refundedAmount <= 0) {
    throw new HTTPError("This order has no refundable payment.", 409);
  }

  const refundPayment = "reservationPaymentId" in payment
    ? await paymentRepo.findReservationPaymentByOrderId(String(order._id))
    : payment;
  if (!refundPayment) {
    throw new HTTPError("Reservation payment record is missing.", 409);
  }

  const result = await paymentRepo.markOrderOrRentPaymentRefunded(
    refundPayment._id.toString(),
    refundPayment.updatedAt,
    canRefundReservationFee(payment, now),
    refundedAmount,
  );
  if (!result.modifiedCount) {
    throw new HTTPError("The payment changed. Reload the order and try again.", 409);
  }
};

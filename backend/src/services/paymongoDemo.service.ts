import mongoose from "mongoose";
import {OrderRepository} from "../repositories/OrderRepository.js";
import {RentRepository} from "../repositories/RentRepository.js";
import {PaymentRepository} from "../repositories/PaymentRepository.js";
import {HTTPError} from "../utils/HttpError.js";
import {isPaymongoDemoSimulationEnabled, PAYMONGO_CHARGE_CENTS} from "../utils/paymongo.js";
import {hasReservationExpired} from "../utils/reservation.js";
import {markReservationPayment} from "./reservation.service.js";

const orderRepo = new OrderRepository();
const rentRepo = new RentRepository();
const paymentRepo = new PaymentRepository();

export async function simulateQrphPayment(orderId: string, intentId: string, userId: string) {
  if (!isPaymongoDemoSimulationEnabled()) {
    throw new HTTPError("Payment simulation is disabled.", 403);
  }
  if (!mongoose.isValidObjectId(orderId) || !intentId.startsWith("pi_")) {
    throw new HTTPError("Payment not found.", 404);
  }

  const order = await orderRepo.getById(orderId) ?? await rentRepo.getById(orderId);
  if (!order || String(order.userID) !== userId) {
    throw new HTTPError("Payment not found.", 404);
  }
  if (order.status === "cancelled") throw new HTTPError("This order is cancelled.", 409);

  const payments = (await paymentRepo.findPaymentsByOrderId(orderId)).filter((payment) => !payment.kind);
  const payment = payments.find((entry) => entry.reservation?.paymentIntentId === intentId || entry.paymentIntentId === intentId);
  if (!payment) throw new HTTPError("Payment intent does not match this order.", 409);

  if (payment.reservation?.paymentIntentId === intentId) {
    const reservation = payment.reservation;
    if (reservation.status === "paid") return;
    if (!reservation.demoSimulationAllowed || reservation.method !== "qrph" || reservation.providerChargeCents !== PAYMONGO_CHARGE_CENTS ||
      !["pending", "failed"].includes(reservation.status ?? "") || hasReservationExpired(payment)) {
      throw new HTTPError("This reservation is not available for simulation.", 409);
    }
    const result = await markReservationPayment(String(payment._id), intentId, true, true);
    if (result?.reservation?.status !== "paid") throw new HTTPError("Reservation could not be confirmed.", 409);
    return;
  }

  if (payment.status === "paid") return;
  if (payments.some((entry) => entry.reservation?.requested && entry.reservation.status !== "paid")) {
    throw new HTTPError("Complete the reservation payment first.", 409);
  }
  if (!payment.demoSimulationAllowed || payment.method !== "qrph" || payment.providerChargeCents !== PAYMONGO_CHARGE_CENTS ||
    !["pending", "failed"].includes(payment.status ?? "")) {
    throw new HTTPError("This payment is not available for simulation.", 409);
  }
  const result = await paymentRepo.markSimulatedPayment(String(payment._id), intentId);
  if (!result) throw new HTTPError("Payment status changed. Refresh the order.", 409);
}

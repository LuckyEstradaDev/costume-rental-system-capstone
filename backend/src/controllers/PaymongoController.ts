import mongoose from "mongoose";
import type {Request, Response} from "express";
import {OrderModel} from "../models/OrderModel.js";
import {PaymentModel} from "../models/PaymentModel.js";
import {RentModel} from "../models/RentModel.js";
import crypto from "crypto";
import {HTTPError} from "../utils/HttpError.js";
import {sendErrorResponse} from "../utils/sendErrorResponse.js";
import type {ITokenRequest} from "../interfaces/ITokenReq.js";
import {markReservationPayment} from "../services/reservation.service.js";
import {handleDamageCheckoutPaid} from "../services/damagePayment.service.js";
import {simulateQrphPayment} from "../services/paymongoDemo.service.js";
import {getPaymongoTestSecret, isPaymongoDemoSimulationEnabled, PAYMONGO_CHARGE_CENTS} from "../utils/paymongo.js";
import {
  getRemainingBalance,
  hasReservationExpired,
  isReservationPaid,
  isReservationRequested,
  isReservationTerminal,
  matchesReservationIntent,
} from "../utils/reservation.js";

async function getOrderPayments(order: {_id: mongoose.Types.ObjectId; paymentID?: mongoose.Types.ObjectId | null | undefined}) {
  const payments = await PaymentModel.find({orderID: order._id}).sort({createdAt: 1, _id: 1}).lean();
  const byId = order.paymentID ? await PaymentModel.findById(order.paymentID).lean() : null;
  const all = byId && !payments.some((p) => String(p._id) === String(byId._id)) ? [...payments, byId] : payments;
  const reservation = all.find((p) => p.reservation?.requested) ?? null;
  const balance = all.find((p) => !p.reservation?.requested) ?? byId ?? all[all.length - 1] ?? null;
  const composed = reservation && balance && String(reservation._id) !== String(balance._id)
    ? {...balance, reservation: reservation.reservation ?? null, reservationPaymentId: reservation._id, balancePaymentId: balance._id}
    : balance ?? reservation;
  return {reservation, balance, composed};
}

export async function Payment(req: ITokenRequest, res: Response) {
  try {
    const {orderId} = req.params as {orderId: string};

    if (!mongoose.isValidObjectId(orderId)) {
      throw new HTTPError("Order not found.", 404);
    }

    const order =
      (await OrderModel.findById(orderId)) ??
      (await RentModel.findById(orderId));

    if (!order) throw new HTTPError("Order not found.", 404);

    if (String(order.userID) !== String(req.user?._id)) {
      throw new HTTPError("You do not have access to this order.", 403);
    }

    const {reservation, balance, composed} = await getOrderPayments(order);
    if (order.status === "cancelled") {
      throw new HTTPError("Payment is unavailable for a cancelled transaction.", 409);
    }
    const payment = composed;
    const isReservation = isReservationRequested(payment);
    const reservationPaid = isReservationPaid(payment);
    const isReservationPayment = isReservation && !reservationPaid;
    const isBalancePayment = isReservation && reservationPaid;
    const targetPayment = isReservationPayment ? reservation : balance;

    if (isReservationPayment && payment?.reservation?.method === "cash") {
      throw new HTTPError("Cash reservations are paid at pickup.", 409);
    }

    if ((targetPayment?.status ?? payment?.status) === "paid") {
      throw new HTTPError("Payment has already been paid.", 409);
    }

    if (isReservationTerminal(payment) && !reservationPaid) {
      throw new HTTPError("Reservation payment is no longer available.", 409);
    }

    if (isReservationPayment && hasReservationExpired(payment)) {
      throw new HTTPError("Reservation payment window has expired.", 409);
    }

    if (!isReservationPayment && (targetPayment?.method ?? payment?.method) === "cash") {
      throw new HTTPError("This payment must be paid in cash.", 409);
    }

    const amount = isReservationPayment
      ? Number(payment?.reservation?.amount ?? 0)
      : isBalancePayment
        ? getRemainingBalance(payment, Number(order.totalAmount ?? 0))
        : Number(targetPayment?.totalAmount ?? order.totalAmount ?? 0);

    if (!Number.isFinite(amount) || amount <= 0) {
      throw new HTTPError("Payment amount is unavailable.", 409);
    }

    if (!targetPayment || !["pending", "failed"].includes(targetPayment.status)) {
      throw new HTTPError("Payment is unavailable.", 409);
    }

    if (targetPayment.quickPay?.reference) {
      throw new HTTPError("Resume this payment through QuickPay.", 409);
    }

    const secretKey = getPaymongoTestSecret();

    const response = await fetch(
      "https://api.paymongo.com/v1/payment_intents",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Basic " + btoa(secretKey + ":"),
        },
        body: JSON.stringify({
          data: {
            attributes: {
              amount: PAYMONGO_CHARGE_CENTS,
              currency: "PHP",
              payment_method_allowed: ["qrph"],
              description: isReservationPayment
                ? `Reservation ${order.referenceID}`
                : isBalancePayment
                  ? `Balance ${order.referenceID}`
                  : `Order ${order.referenceID}`,
            },
          },
        }),
      },
    );

    const intent = await response.json();

    if (!response.ok) {
      throw new HTTPError(
        intent?.errors?.[0]?.detail ?? "Paymongo API call error.",
        response.status,
      );
    }

    const demoSimulationEnabled = isPaymongoDemoSimulationEnabled();
    if (targetPayment?._id) {
      const updatedPayment = await PaymentModel.findOneAndUpdate(
        {_id: targetPayment._id, "quickPay.reference": null},
        isReservationPayment
          ? {$set: {"reservation.paymentIntentId": intent.data.id, "reservation.providerChargeCents": PAYMONGO_CHARGE_CENTS, "reservation.demoSimulationAllowed": demoSimulationEnabled, "reservation.method": "qrph"}}
          : {$set: {paymentIntentId: intent.data.id, providerChargeCents: PAYMONGO_CHARGE_CENTS, demoSimulationAllowed: demoSimulationEnabled, method: "qrph", status: "pending"}},
      );
      if (!updatedPayment) throw new HTTPError("The payment changed. Try again.", 409);
    }

    return res.status(201).json({...intent, paymongoMode: "test", demoSimulationEnabled});
  } catch (error) {
    return sendErrorResponse(res, error, "Paymongo API call error.");
  }
}

export async function simulatePayment(req: ITokenRequest, res: Response) {
  try {
    const {orderId, intentId} = req.params;
    if (typeof orderId !== "string" || typeof intentId !== "string" || !req.user?._id) {
      throw new HTTPError("Invalid payment request.", 400);
    }
    await simulateQrphPayment(orderId, intentId, String(req.user._id));
    return res.sendStatus(204);
  } catch (error) {
    return sendErrorResponse(res, error, "Unable to simulate payment.");
  }
}

export async function webhookHandler(req: Request, res: Response) {
  const signatureHeader = req.headers["paymongo-signature"];
  console.info("PayMongo webhook received", {
    mode: "test",
    hasSignature: typeof signatureHeader === "string",
  });
  res.once("finish", () => {
    console.info("PayMongo webhook response", {status: res.statusCode});
  });

  try {

    const rawBody = req.body as Buffer;

    const secret = process.env.WEBHOOK_TEST_SECRET || process.env.WEBHOOK_SECRET;
    if (!secret) {
      throw new HTTPError("Missing PayMongo test webhook secret.", 500);
    }

    if (!signatureHeader || typeof signatureHeader !== "string") {
      throw new HTTPError("Missing PayMongo signature header.", 400);
    }

    if (!verifyWebhook(rawBody, secret, signatureHeader)) {
      throw new HTTPError("Invalid Paymongo signature.", 400);
    }

    const event = JSON.parse(rawBody.toString("utf8"));

    if (event.data?.attributes?.livemode !== false) {
      throw new HTTPError("PayMongo webhook mode does not match this endpoint.", 400);
    }
    const eventType = event.data?.attributes?.type;
    console.info("PayMongo test webhook signature verified", {eventType});
    const resource = event.data?.attributes?.data;
    const intentId = resource?.attributes?.payment_intent_id;

    if (eventType === "checkout_session.payment.paid") {
      await handleDamageCheckoutPaid(resource);
    } else if (
      intentId &&
      (eventType === "payment.paid" || eventType === "payment.failed")
    ) {
      const isPaid = eventType === "payment.paid";

      const payment = await PaymentModel.findOne({
        $or: [
          {paymentIntentId: intentId},
          {"reservation.paymentIntentId": intentId},
        ],
      });

      if (!payment) {
        console.log("No pending payment matched intent", intentId);
      } else if (isPaid && (
        resource?.attributes?.currency !== "PHP" ||
        resource?.attributes?.amount !== (matchesReservationIntent(payment, intentId)
          ? payment.reservation?.providerChargeCents ?? Math.round(Number(payment.reservation?.amount ?? 0) * 100)
          : payment.providerChargeCents ?? Math.round(Number(payment.totalAmount ?? 0) * 100))
      )) {
        throw new HTTPError("PayMongo payment amount does not match the expected charge.", 409);
      } else if (matchesReservationIntent(payment, intentId)) {
        await markReservationPayment(payment._id.toString(), intentId, isPaid);
      } else {
        await PaymentModel.findOneAndUpdate(
          {paymentIntentId: intentId, status: "pending"},
          {
            $set: isPaid
              ? {status: "paid", paidAt: new Date()}
              : {status: "failed"},
          },
        );
      }
    } else {
      console.log("Unhandled webhook event:", eventType, intentId);
    }

    return res.status(200).json({
      received: true,
    });
  } catch (error) {
    return sendErrorResponse(res, error, "Paymongo webhook error.");
  }
}

function verifyWebhook(
  rawBody: Buffer,
  secret: string,
  signatureHeader: string,
): boolean {
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((pair) => {
      const [key, ...rest] = pair.trim().split("=");
      return [key, rest.join("=")];
    }),
  );

  const timestamp = parts.t;
  if (!timestamp) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest("hex");

  const expectedBuffer = Buffer.from(expected, "hex");

  const candidate = parts.te;
  if (!candidate) return false;
  const candidateBuffer = Buffer.from(candidate, "hex");
  return candidateBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, candidateBuffer);
}

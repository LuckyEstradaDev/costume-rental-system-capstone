import {OrderModel} from "../models/OrderModel.js";
import {PaymentModel} from "../models/PaymentModel.js";

export const findQuickPayOrder = (referenceID: string, userID: string) =>
  OrderModel.findOne({referenceID, userID, damagePenaltyRentId: null}).lean();

export const findQuickPayPayment = (paymentId: string, orderId: string) =>
  PaymentModel.findOne({
    _id: paymentId, orderID: orderId, kind: {$exists: false},
    "reservation.requested": {$ne: true},
  }).lean();

export const findQuickPayAttempt = (reference: string) =>
  PaymentModel.findOne({"quickPay.reference": reference}).lean();

export const claimQuickPayAttempt = (
  paymentId: string, reference: string, amount: number, livemode: boolean, previousReference?: string,
) => PaymentModel.findOneAndUpdate({
  _id: paymentId, status: "pending", paymentIntentId: null,
  "quickPay.reference": previousReference ?? null,
}, {$set: {quickPay: {reference, amount, livemode, channel: "qrph"}}}, {new: true}).lean();

export const saveQuickPayCheckout = (reference: string, checkoutId: string) =>
  PaymentModel.updateOne({"quickPay.reference": reference}, {$set: {"quickPay.checkoutId": checkoutId}});

export const settleQuickPayPayment = (reference: string, checkoutId: string, amount: number, paidAt: Date, livemode: boolean) =>
  PaymentModel.updateOne({
    "quickPay.reference": reference,
    "quickPay.checkoutId": {$in: [null, checkoutId]},
    "quickPay.livemode": livemode,
    "quickPay.amount": amount,
    status: {$in: ["pending", "cancelled"]},
    ...(livemode ? {} : {"quickPay.testPaidAt": null}),
  }, {$set: {
    "quickPay.checkoutId": checkoutId,
    ...(livemode ? {status: "paid", paidAt, totalAmount: amount / 100} : {"quickPay.testPaidAt": paidAt}),
  }});

import {randomUUID} from "node:crypto";
import {HTTPError} from "../utils/HttpError.js";
import {
  claimQuickPayAttempt, findQuickPayAttempt, findQuickPayOrder, findQuickPayPayment,
  saveQuickPayCheckout, settleQuickPayPayment,
} from "../repositories/QuickPayRepository.js";
import {PaymentRepository} from "../repositories/PaymentRepository.js";

const payments = new PaymentRepository();
const QUICKPAY_CHARGE_CENTS = 10000;

type Checkout = {
  id: string;
  reference: string;
  amount: number;
  currency: string;
  status: string;
  livemode: boolean;
  expires_at?: string;
  qr?: {channel?: string; image?: string};
  paid_at?: string | null;
};

function config() {
  const key = process.env.QUICKPAY_API_KEY;
  const secret = process.env.QUICKPAY_WEBHOOK_SECRET;
  const clientUrl = process.env.CLIENT_URL;
  if (!key || !/^qp_(test|live)_/.test(key) || !secret || !clientUrl) return null;
  return {key, secret, clientUrl, livemode: key.startsWith("qp_live_")};
}

export const getQuickPayConfig = config;

async function getOrderPayment(reference: string, userId: string) {
  const order = await findQuickPayOrder(reference, userId);
  if (!order?.paymentID) throw new HTTPError("Order not found.", 404);
  const orderId = String(order._id);
  const [payment, reservation] = await Promise.all([
    findQuickPayPayment(String(order.paymentID), orderId),
    payments.findReservationPaymentByOrderId(orderId),
  ]);
  if (!payment || reservation || !["qrph", "online"].includes(payment.method ?? "")) {
    throw new HTTPError("QuickPay is available for online purchases without a reservation.", 409);
  }
  return {order, payment};
}

export async function getQuickPayStatus(reference: string, userId: string) {
  const {order, payment} = await getOrderPayment(reference, userId);
  const amount = payment.quickPay?.amount ?? QUICKPAY_CHARGE_CENTS;
  const settings = config();
  return {
    amount, status: payment.quickPay?.testPaidAt ? "paid" : payment.status,
    available: Boolean(settings && order.status !== "cancelled" && payment.status === "pending" && !payment.quickPay?.testPaidAt &&
      !payment.paymentIntentId &&
      (payment.quickPay?.livemode === undefined || payment.quickPay.livemode === settings.livemode)),
    started: Boolean(payment.quickPay?.reference),
    livemode: payment.quickPay?.livemode ?? settings?.livemode ?? false,
  };
}

async function requestCheckout(key: string, path: string, init: RequestInit = {}): Promise<Checkout> {
  let response: globalThis.Response;
  try {
    response = await fetch(`https://quickpayph.com/api/v1/checkouts${path}`, {
      ...init, headers: {...init.headers, Authorization: `Bearer ${key}`},
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new HTTPError("QuickPay could not be reached. Try again.", 502);
  }
  if (!response.ok) throw new HTTPError("QuickPay could not load the checkout. Try again.", 502);
  return await response.json() as Checkout;
}

export async function startQuickPayCheckout(reference: string, userId: string) {
  const settings = config();
  if (!settings) throw new HTTPError("QuickPay is unavailable.", 503);
  const {order, payment} = await getOrderPayment(reference, userId);
  if (order.status === "cancelled" || payment.status !== "pending" || payment.paymentIntentId) {
    throw new HTTPError("QuickPay is unavailable for this order.", 409);
  }
  let attempt = payment.quickPay;
  if (attempt?.testPaidAt) return {status: "paid" as const};
  if (attempt?.reference && attempt.livemode !== settings.livemode) {
    throw new HTTPError("The existing checkout does not match this payment.", 409);
  }
  const existing = attempt?.checkoutId
    ? await requestCheckout(settings.key, `/${encodeURIComponent(attempt.checkoutId)}`)
    : null;
  if (!attempt?.reference || existing?.status === "expired") {
    const claimed = await claimQuickPayAttempt(String(payment._id), randomUUID(), QUICKPAY_CHARGE_CENTS,
      settings.livemode, attempt?.reference ?? undefined);
    if (!claimed?.quickPay?.reference) throw new HTTPError("The payment changed. Try again.", 409);
    attempt = claimed.quickPay;
  }
  if (!attempt.reference || !attempt.amount) throw new HTTPError("QuickPay is unavailable for this order.", 409);
  const amount = attempt.amount;
  const returnUrl = new URL("/dashboard/payment/quickpay", settings.clientUrl);
  returnUrl.searchParams.set("order_id", reference);
  const isQrPh = attempt.channel === "qrph";
  const checkout = existing && existing.status !== "expired" &&
    (existing.status !== "open" || !isQrPh || existing.qr?.image)
    ? existing
    : await requestCheckout(settings.key, "", {
        method: "POST",
        headers: {"Content-Type": "application/json", "Idempotency-Key": attempt.reference},
        body: JSON.stringify({
          amount, currency: "PHP", reference: attempt.reference, description: `Order ${reference}`,
          success_url: returnUrl.toString(), cancel_url: returnUrl.toString(),
          ...(isQrPh ? {channel: "qrph"} : {}),
        }),
      });
  if (checkout.reference !== attempt.reference || checkout.amount !== amount ||
      checkout.currency !== "PHP" || checkout.livemode !== settings.livemode || !checkout.id) {
    throw new HTTPError("QuickPay returned an unexpected checkout.", 502);
  }
  await saveQuickPayCheckout(attempt.reference, checkout.id);
  if (checkout.status === "paid") {
    await confirmQuickPayCheckout(checkout, settings.livemode);
    return {status: "paid" as const};
  }
  if (checkout.status !== "open") throw new HTTPError("QuickPay checkout is unavailable.", 409);
  if (!isQrPh) {
    throw new HTTPError("This order has an earlier QuickPay checkout. Try again after it expires.", 409);
  }

  if (checkout.qr?.channel && checkout.qr.channel !== "qrph") {
    throw new HTTPError("QuickPay returned a different payment method.", 502);
  }
  const qrImage = getQrImage(checkout.qr?.image);
  if (settings.livemode && !qrImage) {
    throw new HTTPError("QuickPay did not return a QR Ph image. Try again.", 502);
  }
  return {
    status: "open" as const, amount, checkoutId: checkout.id, qrImage, expiresAt: checkout.expires_at ?? null,
  };
}

function getQrImage(image: string | undefined) {
  if (!image || typeof image !== "string") return null;
  if (/^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/.test(image)) return image;
  if (/^iVBOR[A-Za-z0-9+/]+=*$/.test(image)) return `data:image/png;base64,${image}`;
  if (/^https:\/\//i.test(image)) return image;
  return null;
}

export async function confirmQuickPayWebhook(checkout: Checkout) {
  const settings = config();
  if (!settings) throw new HTTPError("QuickPay is unavailable.", 503);
  if (typeof checkout.reference !== "string" || typeof checkout.id !== "string") {
    throw new HTTPError("Invalid QuickPay payment.", 400);
  }
  if (!await findQuickPayAttempt(checkout.reference)) return;
  const verified = await requestCheckout(settings.key, `/${encodeURIComponent(checkout.id)}`);
  if (verified.id !== checkout.id || verified.reference !== checkout.reference) {
    throw new HTTPError("QuickPay payment does not match the event.", 409);
  }
  await confirmQuickPayCheckout(verified, settings.livemode);
}

async function confirmQuickPayCheckout(checkout: Checkout, livemode: boolean) {
  if (typeof checkout.reference !== "string" || typeof checkout.id !== "string" ||
      checkout.currency !== "PHP" || checkout.status !== "paid" || checkout.livemode !== livemode) {
    throw new HTTPError("Invalid QuickPay payment.", 400);
  }
  const payment = await findQuickPayAttempt(checkout.reference);
  if (!payment?.quickPay) return;
  if (payment.quickPay.amount !== checkout.amount || payment.quickPay.livemode !== livemode ||
      (payment.quickPay.checkoutId && payment.quickPay.checkoutId !== checkout.id)) {
    throw new HTTPError("QuickPay payment does not match the order.", 409);
  }
  const paidAt = checkout.paid_at ? new Date(checkout.paid_at) : new Date();
  if (!Number.isFinite(paidAt.getTime())) throw new HTTPError("Invalid QuickPay payment date.", 400);
  await settleQuickPayPayment(checkout.reference, checkout.id, checkout.amount, paidAt, livemode);
}

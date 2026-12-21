# QuickPay integration code

New QuickPay checkouts charge ₱100 in full and display a QR Ph code in the app. A verified live payment marks the order paid. A sandbox confirmation stays on the test checkout and does not mark the order paid for fulfillment.

## Environment and webhook

Set these in the backend environment. Use a QuickPay API key with Read and Checkouts permissions.

```dotenv
QUICKPAY_API_KEY=<QuickPay API key>
QUICKPAY_WEBHOOK_SECRET=<signing secret for this endpoint>
CLIENT_URL=https://<frontend-host>
```

Set `NEXT_PUBLIC_QUICKPAY_ENABLED=true` in the frontend environment.

Subscribe to `checkout.paid` at `https://<backend-host>/api/quickpay/webhook`. See [QuickPay's API reference](https://quickpayph.com/docs/reference.html) and [webhook guide](https://quickpayph.com/docs/webhooks.html).

## Route and schema wiring

In `backend/src/app.ts`, import the router and mount it **before** `express.json()` so the webhook handler receives the original request bytes.

```ts
import QuickPayRoutes from "./routes/QuickPayRoutes.js";

app.use("/api/quickpay", QuickPayRoutes);
app.use(express.json());
```

In `backend/src/models/PaymentModel.ts`, use this embedded schema and add `quickPay: {type: quickPaySchema, default: undefined}` to the payment schema.

```ts
const quickPaySchema = new Schema({
  reference: {type: String, required: true},
  amount: {type: Number, required: true},
  livemode: {type: Boolean, required: true},
  checkoutId: String,
  channel: {type: String, enum: ["qrph"]},
  testPaidAt: Date,
}, {_id: false});
```

The purchase and package checkout forms use `purchasePaymentPath.ts` to open the QuickPay screen for eligible purchases. The order details page uses the same helper for its payment button. `OrderController.ts` returns the created order's reference and total. `PaymongoController.ts` blocks a new PayMongo intent when the payment already belongs to a QuickPay checkout.

## Source files

### `backend/src/routes/QuickPayRoutes.ts`

```ts
import express from "express";
import {quickPayOrder, quickPayWebhook} from "../controllers/QuickPayController.js";
import {authenticateToken} from "../middleware/authenticateToken.js";

const router = express.Router();
router.post("/webhook", express.raw({type: "application/json"}), quickPayWebhook);
router.get("/orders/:reference", authenticateToken, quickPayOrder);
router.post("/orders/:reference", authenticateToken, quickPayOrder);

export default router;
```

### `backend/src/controllers/QuickPayController.ts`

```ts
import {createHmac, timingSafeEqual} from "node:crypto";
import type {Request, Response} from "express";
import type {ITokenRequest} from "../interfaces/ITokenReq.js";
import {
  confirmQuickPayWebhook, getQuickPayConfig, getQuickPayStatus, startQuickPayCheckout,
} from "../services/quickPay.service.js";
import {HTTPError} from "../utils/HttpError.js";
import {sendErrorResponse} from "../utils/sendErrorResponse.js";

export async function quickPayOrder(req: ITokenRequest, res: Response) {
  try {
    const {reference} = req.params;
    if (!req.user?._id || typeof reference !== "string" || !/^ORD-[A-Z0-9-]+$/.test(reference)) {
      throw new HTTPError("Invalid order reference.", 400);
    }
    const userId = String(req.user._id);
    return res.json(await (req.method === "POST"
      ? startQuickPayCheckout(reference, userId)
      : getQuickPayStatus(reference, userId)));
  } catch (error) {
    return sendErrorResponse(res, error, "QuickPay checkout failed.");
  }
}

export async function quickPayWebhook(req: Request, res: Response) {
  try {
    const settings = getQuickPayConfig();
    if (!settings) throw new HTTPError("QuickPay is unavailable.", 503);
    const body: unknown = req.body;
    const header = req.get("QuickPay-Signature");
    if (!Buffer.isBuffer(body) || !header) throw new HTTPError("Invalid QuickPay signature.", 400);
    const parts = Object.fromEntries(header.split(",").map((part) => part.trim().split("=", 2)));
    const timestamp = parts.t ?? "";
    const signature = parts.v1 ?? "";
    const expected = createHmac("sha256", settings.secret).update(`${timestamp}.`).update(body).digest();
    if (!/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
        !/^[a-f0-9]{64}$/i.test(signature) || !timingSafeEqual(expected, Buffer.from(signature, "hex"))) {
      throw new HTTPError("Invalid QuickPay signature.", 400);
    }
    let event: {type?: string; livemode?: boolean; data?: Parameters<typeof confirmQuickPayWebhook>[0]};
    try {
      event = JSON.parse(body.toString("utf8"));
    } catch {
      throw new HTTPError("Invalid QuickPay event.", 400);
    }
    if (event?.type === "checkout.paid" && event.livemode === settings.livemode && event.data) {
      await confirmQuickPayWebhook(event.data);
    }
    return res.sendStatus(204);
  } catch (error) {
    return sendErrorResponse(res, error, "QuickPay webhook failed.");
  }
}
```

### `backend/src/services/quickPay.service.ts`

```ts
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
```

### `backend/src/repositories/QuickPayRepository.ts`

```ts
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
```

### `frontend/app/(protected)/dashboard/payment/quickpay/page.tsx`

```tsx
import {QuickPayCheckout} from "@/features/user-dashboard/payment/components/QuickPayCheckout";

export default async function QuickPayPage({searchParams}: {searchParams: Promise<{order_id?: string}>}) {
  const {order_id} = await searchParams;
  return <QuickPayCheckout reference={typeof order_id === "string" ? order_id : ""} />;
}
```

### `frontend/features/user-dashboard/payment/components/QuickPayCheckout.tsx`

```tsx
"use client";

import {isAxiosError} from "axios";
import {useEffect, useState} from "react";
import Image from "next/image";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {BackLink} from "@/components/ui/back-navigation";
import {Button} from "@/components/ui/button";
import {api} from "@/lib/axios";
import {formatCurrency} from "@/lib/formatters";

type PaymentStatus = {amount: number; status: string; available: boolean; started: boolean; livemode: boolean};
type Checkout = {
  status: "open"; amount: number; checkoutId: string; qrImage: string | null; expiresAt: string | null;
} | {status: "paid"};

export function QuickPayCheckout({reference}: {reference: string}) {
  const client = useQueryClient();
  const [expiredCheckoutId, setExpiredCheckoutId] = useState<string>();
  const queryKey = ["quickpay-order", reference];
  const orderPath = `/dashboard/orders/${encodeURIComponent(reference)}`;
  const endpoint = `/api/quickpay/orders/${encodeURIComponent(reference)}`;
  const status = useQuery({
    queryKey, enabled: Boolean(reference),
    queryFn: async () => (await api.get<PaymentStatus>(endpoint)).data,
    refetchInterval: (query) => query.state.data?.status === "pending" && query.state.data.started ? 3000 : false,
  });
  const checkout = useMutation({
    mutationFn: async () => (await api.post<Checkout>(endpoint)).data,
    onSuccess: () => {
      setExpiredCheckoutId(undefined);
      void client.invalidateQueries({queryKey});
    },
  });
  const activeCheckout = checkout.data?.status === "open" ? checkout.data : null;
  const checkoutId = activeCheckout?.checkoutId;
  const expiresAt = activeCheckout?.expiresAt;
  useEffect(() => {
    if (!checkoutId || !expiresAt) return;
    const timeRemaining = Date.parse(expiresAt) - Date.now();
    if (!Number.isFinite(timeRemaining)) return;
    const timer = window.setTimeout(() => setExpiredCheckoutId(checkoutId), Math.max(0, timeRemaining));
    return () => window.clearTimeout(timer);
  }, [checkoutId, expiresAt]);
  const expired = Boolean(checkoutId && expiredCheckoutId === checkoutId);
  const error = checkout.error ?? status.error;
  const payment = status.data;

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <BackLink href={reference ? orderPath : "/dashboard/orders"}>Back to order</BackLink>
      <section className="space-y-4 rounded-lg border bg-card p-6">
        <h1 className="text-2xl font-semibold">Pay with QR Ph</h1>
        {reference && <p className="text-sm text-muted-foreground">{reference}</p>}
        {status.isLoading && <p role="status">Loading payment…</p>}
        {!reference && <p>Open QuickPay from an order to continue.</p>}
        {payment?.status === "paid" && <p role="status">{payment.livemode ? "Payment confirmed." : "Test payment confirmed."}</p>}
        {payment?.status !== "paid" && payment?.available && (
          <>
            <p>Full QuickPay payment: <strong>{formatCurrency((activeCheckout?.amount ?? payment.amount) / 100)}</strong></p>
            {!payment.livemode && <p className="text-sm text-muted-foreground">Test mode. No money is charged.</p>}
            {activeCheckout && !expired ? (
              <div className="space-y-3">
                {activeCheckout.qrImage && (
                  <>
                    <Image
                      src={activeCheckout.qrImage}
                      alt="QR Ph code for this payment"
                      width={256}
                      height={256}
                      unoptimized
                      referrerPolicy="no-referrer"
                      className="h-auto w-64 max-w-full rounded-md bg-white"
                    />
                    {payment.livemode && (
                      <p className="text-sm text-muted-foreground">Scan with GCash, Maya, or a participating bank app.</p>
                    )}
                  </>
                )}
                {!payment.livemode && (
                  <p className="break-all text-sm text-muted-foreground">Test checkout ID: {activeCheckout.checkoutId}</p>
                )}
                <p className="text-sm text-muted-foreground" role="status">Waiting for payment confirmation.</p>
              </div>
            ) : (
              <>
                {expired && <p role="status" className="text-sm text-muted-foreground">This QR Ph code expired.</p>}
                <Button onClick={() => checkout.mutate()} disabled={checkout.isPending}>
                  {checkout.isPending ? "Loading QR Ph code…" : expired ? "Get a new QR Ph code" : "Show QR Ph code"}
                </Button>
              </>
            )}
          </>
        )}
        {payment && payment.status !== "paid" && !payment.available && <p>QuickPay is unavailable for this order.</p>}
        {error && <p role="alert" className="text-sm text-destructive">
          {isAxiosError<{message?: string}>(error) ? error.response?.data?.message ?? "QuickPay is unavailable." : "QuickPay is unavailable."}
        </p>}
      </section>
    </div>
  );
}
```

### `frontend/features/user-dashboard/payment/helpers/purchasePaymentPath.ts`

```ts
export function usesQuickPayForPurchase(hasReservation: boolean) {
  return process.env.NEXT_PUBLIC_QUICKPAY_ENABLED === "true" &&
    !hasReservation;
}

export function paymentPath(reference: string, useQuickPay: boolean) {
  const page = useQuickPay ? "quickpay" : "status";
  return `/dashboard/payment/${page}?order_id=${encodeURIComponent(reference)}`;
}
```

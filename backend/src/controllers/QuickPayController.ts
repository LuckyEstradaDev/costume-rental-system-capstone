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

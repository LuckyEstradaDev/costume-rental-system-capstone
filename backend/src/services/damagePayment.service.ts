import {HTTPError} from "../utils/HttpError.js";
import {changeDamageCase, getDamageCase, getDamageCases, getDamageTransaction, type DamageCase} from "../repositories/DamageRepository.js";
import {inputObject} from "./damageInspection.service.js";
import {finalizeRentalPenalty} from "./rentalPenalty.service.js";
import {getPaymongoLiveSecret, PAYMONGO_CHARGE_CENTS} from "../utils/paymongo.js";

type ProviderPayment = {id: string; amount: number; currency: string};

export const damageBalanceCents = (entry: DamageCase) =>
  entry.settlement?.paidAt || entry.purchaseWaived ? 0 : entry.inspectionBalanceCents ??
    Math.max(0, entry.feeCents - entry.depositAppliedCents - (entry.settlement?.cents ?? 0));

export function paymentSummary(cases: DamageCase[]) {
  const inspections = new Set<string>();
  let deposit = 0;
  let total = 0;
  let due = 0;
  let returned = 0;
  for (const item of cases) {
    total += item.feeCents;
    returned += item.depositReturnedCents;
    if (item.inspectionBalanceCents != null) {
      const key = String(item.operationId);
      if (inspections.has(key)) continue;
      inspections.add(key);
    }
    deposit += item.inspectionDepositCents ?? item.depositAppliedCents;
    due += damageBalanceCents(item);
  }
  return {total, deposit, returned, due};
}

const paymentAmount = (entry: DamageCase) => entry.paymentTotalCents ?? damageBalanceCents(entry);

async function syncReceipt(owner: DamageCase) {
  if (owner.source === "rental-penalty" && owner.transactionId) {
    await finalizeRentalPenalty(owner.transactionId);
    return;
  }
  const receipt = owner.settlement;
  if (!owner.paymentCaseIds?.length || !receipt?.paidAt) return;
  for (const id of owner.paymentCaseIds) {
    if (id === String(owner._id)) continue;
    await changeDamageCase({
      _id: id, transactionId: owner.transactionId, "settlement.paidAt": null,
    }, {$set: {
      settlement: {method: receipt.method, paidAt: receipt.paidAt, cents: 0,
        staff: receipt.staff, providerPaymentId: receipt.providerPaymentId},
      "onlinePayment.state": "closed",
    }});
  }
}

async function paymentOwner(id: string, expected?: unknown, revision?: unknown) {
  const requested = await getDamageCase(id);
  if (!requested?.transactionId || requested.source === "inventory") throw new HTTPError("Damage case not found.", 404);
  if (requested.rentalPenalty && requested.rentalPenalty.revision !== revision) {
    throw new HTTPError("The penalties changed. Refresh the order.", 409);
  }
  const cases = await paymentCases(requested);
  const pending = cases.filter((item) => damageBalanceCents(item) > 0)
    .sort((a, b) => String(a._id).localeCompare(String(b._id)));
  if (cases.some((item) => item.condition === "processing")) throw new HTTPError("Finish the inspection before collecting payment.", 409);
  const first = pending[0];
  if (!first || !pending.some((item) => String(item._id) === String(requested._id))) {
    throw new HTTPError("The balance changed. Refresh the order.", 409);
  }
  const ids = pending.map((item) => String(item._id));
  for (const item of cases) {
    if (item.settlement?.paidAt && item.paymentCaseIds?.some((key) => ids.includes(key))) {
      await syncReceipt(item);
      throw new HTTPError("Payment was already recorded. Refresh the order.", 409);
    }
  }
  const total = paymentSummary(pending).due;
  if (expected !== undefined && expected !== total) throw new HTTPError("The damage balance changed. Refresh the order.", 409);
  if (first.paymentCaseIds?.join() === ids.join() && first.paymentTotalCents === total) return first;
  for (const item of pending) {
    if (item.onlinePayment?.state === "creating") throw new HTTPError("Checkout is being created. Retry shortly.", 409);
    if (item.onlinePayment?.state === "open" || item.onlinePayment?.state === "closing") await stopOnlineCheckout(item);
  }
  const owner = await changeDamageCase({
    _id: first._id, "settlement.paidAt": null, onlineAttempt: first.onlineAttempt,
    "onlinePayment.state": {$in: [null, "closed"]},
    ...(first.rentalPenalty ? {"rentalPenalty.revision": first.rentalPenalty.revision} : {}),
    paymentCaseIds: first.paymentCaseIds ?? null,
  }, {$set: {paymentCaseIds: ids, paymentTotalCents: total}});
  if (!owner) throw new HTTPError("Payment options changed. Refresh the order.", 409);
  return owner;
}

async function paymentCases(requested: DamageCase) {
  if (requested.source === "rental-penalty") {
    const rent = await getDamageTransaction(String(requested.transactionId));
    if (rent?.type !== "rent" || rent.status !== "returned") {
      throw new HTTPError("Finish the return inspection before collecting payment.", 409);
    }
    return [requested];
  }
  return getDamageCases({transactionId: requested.transactionId,
    source: {$in: ["rental-return", "purchase-exchange"]}, purchasePriceCents: null});
}

export async function hasUnpaidExchangeDamage(exchangeId: string) {
  return (await getDamageCases({exchangeId, source: "purchase-exchange"}))
    .some((entry) => entry.condition === "processing" || damageBalanceCents(entry) > 0);
}

function providerRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value));
}

function sessionInfo(resource: unknown) {
  const session = providerRecord(resource);
  const attributes = providerRecord(session.attributes);
  const payments: unknown[] = Array.isArray(attributes.payments) ? attributes.payments : [];
  let paid: ProviderPayment | undefined;
  for (const entry of payments) {
    const payment = providerRecord(entry);
    const meta = providerRecord(payment.attributes);
    if (meta.status === "paid" && typeof payment.id === "string" &&
        typeof meta.amount === "number" && typeof meta.currency === "string") {
      paid = {id: payment.id, amount: meta.amount, currency: meta.currency};
    }
  }
  return {
    id: typeof session.id === "string" ? session.id : "",
    url: typeof attributes.checkout_url === "string" ? attributes.checkout_url : "",
    status: attributes.status,
    paid,
  };
}

const checkoutPath = "/checkout_sessions";

async function paymongo(path: string, method: "GET" | "POST", body?: unknown, key?: string, legacySession = false) {
  const secret = legacySession ? process.env.PAYMONGO_TEST_SECRET_KEY : getPaymongoLiveSecret();
  if (!secret || (legacySession && !secret.startsWith("sk_test_"))) {
    throw new HTTPError("PayMongo checkout key is not configured.", 503);
  }
  const response = await fetch(`https://api.paymongo.com${path}`, {
    method,
    headers: {
      Authorization: "Basic " + Buffer.from(secret + ":").toString("base64"),
      "Content-Type": "application/json",
      ...(key ? {"Idempotency-Key": key} : {}),
    },
    ...(body === undefined ? {} : {body: JSON.stringify(body)}),
    signal: AbortSignal.timeout(15000),
  });
  const data = providerRecord(await response.json());
  return {ok: response.ok, session: sessionInfo(data.data)};
}

async function recordPaymongoSettlement(entry: DamageCase, sessionId: string, payment: ProviderPayment) {
  if (entry.settlement?.providerPaymentId === payment.id) return syncReceipt(entry);
  const cents = paymentAmount(entry);
  const expectedCharge = entry.onlinePayment?.providerChargeCents;
  if (!cents || !expectedCharge || payment.currency !== "PHP" || payment.amount !== expectedCharge) {
    throw new HTTPError("The PayMongo payment does not match the case balance.", 409);
  }

  const paid = await changeDamageCase({
    _id: entry._id, "onlinePayment.sessionId": sessionId, "settlement.paidAt": null,
  }, {$set: {
    settlement: {method: "paymongo", cents, paidAt: new Date(), providerPaymentId: payment.id},
    "onlinePayment.state": "closed",
  }});
  const recorded = paid ?? await getDamageCase(String(entry._id));
  if (recorded?.settlement?.providerPaymentId === payment.id) await syncReceipt(recorded);
}

export async function handleDamageCheckoutPaid(resource: unknown) {
  const {id, paid} = sessionInfo(resource);
  if (!id || !paid) return;
  const [entry] = await getDamageCases({"onlinePayment.sessionId": id});
  if (entry) await recordPaymongoSettlement(entry, id, paid);
}

const eligibleBalance = (entry: DamageCase) =>
  entry.source !== "inventory" && entry.condition !== "processing" && damageBalanceCents(entry) > 0;

export async function startDamageCheckout(id: string, expected?: unknown, revision?: unknown): Promise<{url: string}> {
  let entry = await paymentOwner(id, expected, revision);
  id = String(entry._id);
  if (!entry?.transactionId) throw new HTTPError("Damage case not found.", 404);
  if (!eligibleBalance(entry)) throw new HTTPError("There is no damage balance to pay.", 409);
  if (entry.onlinePayment?.state === "open" && !entry.onlinePayment.providerChargeCents) {
    await stopOnlineCheckout(entry);
    const updated = await getDamageCase(id);
    if (!updated) throw new HTTPError("Damage case not found.", 404);
    entry = updated;
  }
  if (entry.onlinePayment?.state === "open" && entry.onlinePayment.checkoutUrl) {
    return {url: entry.onlinePayment.checkoutUrl};
  }
  if (entry.onlinePayment?.state === "closing") {
    throw new HTTPError("Staff is settling this balance at the counter.", 409);
  }

  const clientOrigin = process.env.CLIENT_URL;
  if (!clientOrigin) throw new HTTPError("The payment return URL is unavailable.", 503);
  const order = await getDamageTransaction(String(entry.transactionId));
  if (!order?.referenceID) throw new HTTPError("Order reference unavailable.", 409);
  const orderUrl = new URL(`/admin/orders/${encodeURIComponent(order.referenceID)}#damage-payment`, clientOrigin).toString();
  if (!entry.onlinePayment?.state || entry.onlinePayment.state === "closed") {
    const reopening = entry.onlinePayment?.state === "closed";
    const claimed = await changeDamageCase({
      _id: entry._id, onlineAttempt: entry.onlineAttempt, paymentTotalCents: entry.paymentTotalCents, "settlement.paidAt": null,
      "onlinePayment.state": reopening ? "closed" : null,
    }, {
      ...(reopening ? {$inc: {onlineAttempt: 1}} : {}),
      $set: {onlinePayment: {state: "creating"}},
    });
    const current = claimed ?? await getDamageCase(id);
    if (current?.paymentTotalCents !== entry.paymentTotalCents) throw new HTTPError("Refresh the damage balance.", 409);
    if (!current || !eligibleBalance(current)) throw new HTTPError("The case is already settled.", 409);
    entry = current;
  }
  if (entry.onlinePayment?.state === "open" && entry.onlinePayment.checkoutUrl) {
    return {url: entry.onlinePayment.checkoutUrl};
  }
  if (entry.onlinePayment?.state !== "creating") throw new HTTPError("The payment method changed. Refresh and retry.", 409);

  const result = await paymongo(`/v2${checkoutPath}`, "POST", {data: {attributes: {
    line_items: [{name: `Return penalties for ${order.referenceID}`, amount: PAYMONGO_CHARGE_CENTS, quantity: 1, currency: "PHP"}],
    payment_method_types: ["qrph"],
    reference_number: entry.referenceID,
    success_url: orderUrl,
    cancel_url: orderUrl,
  }}}, `morena-damage-${entry._id}-${entry.onlineAttempt}`);
  const {id: sessionId, url} = result.session;
  if (!result.ok || !sessionId || !url.startsWith("https://checkout.paymongo.com/")) {
    throw new HTTPError("PayMongo could not open this checkout. Try again.", 502);
  }

  const stored = await changeDamageCase({_id: entry._id, onlineAttempt: entry.onlineAttempt, "onlinePayment.state": "creating", "settlement.paidAt": null}, {
    $set: {onlinePayment: {state: "open", sessionId, checkoutUrl: url, providerChargeCents: PAYMONGO_CHARGE_CENTS}},
  });
  if (stored) return {url};
  const latest = await getDamageCase(id);
  if (latest?.onlinePayment?.state === "open" && latest.onlinePayment.sessionId === sessionId) return {url};
  throw new HTTPError("The payment method changed. Refresh and retry.", 409);
}

async function stopOnlineCheckout(entry: DamageCase) {
  if (!entry.onlinePayment?.state || entry.onlinePayment.state === "closed") return;
  const sessionId = entry.onlinePayment.sessionId;
  if (!sessionId) {
    throw new HTTPError("Payment options changed. Refresh and retry.", 409);
  }
  const claimed = await changeDamageCase({
    _id: entry._id, "settlement.paidAt": null,
    "onlinePayment.sessionId": sessionId, "onlinePayment.state": {$in: ["open", "closing"]},
  }, {$set: {"onlinePayment.state": "closing"}});
  if (!claimed) throw new HTTPError("The payment status changed. Refresh the case.", 409);

  const path = `/v1${checkoutPath}/${encodeURIComponent(sessionId)}`;
  const legacySession = !entry.onlinePayment?.providerChargeCents;
  const expiration = await paymongo(`${path}/expire`, "POST", undefined, undefined, legacySession);
  const result = expiration.ok ? expiration : await paymongo(path, "GET", undefined, undefined, legacySession);
  if (result.session.paid) {
    if (legacySession) throw new HTTPError("This test checkout was already paid. Review it before collecting a live payment.", 409);
    await recordPaymongoSettlement(entry, sessionId, result.session.paid);
    throw new HTTPError("PayMongo has already received the payment.", 409);
  }
  if (!result.ok || result.session.status !== "expired") {
    await changeDamageCase({_id: entry._id, "settlement.paidAt": null, "onlinePayment.state": "closing"}, {
      $set: {"onlinePayment.state": "open"},
    });
    throw new HTTPError("PayMongo is still processing this checkout. Wait for confirmation before collecting cash.", 409);
  }

  await changeDamageCase({
    _id: entry._id, "settlement.paidAt": null, "onlinePayment.sessionId": sessionId,
  }, {$set: {"onlinePayment.state": "closed"}});
}

export async function prepareCounterPayment(id: string, expected?: unknown, revision?: unknown) {
  const entry = await paymentOwner(id, expected, revision);
  if (!entry || !eligibleBalance(entry)) throw new HTTPError("There is no damage balance to pay.", 409);
  if (!entry.onlinePayment?.sessionId && entry.onlinePayment?.state !== "closed") {
    const claimed = await changeDamageCase({
      _id: entry._id, onlineAttempt: entry.onlineAttempt,
      "onlinePayment.state": null, "settlement.paidAt": null,
    }, {
      $set: {onlinePayment: {state: "closed"}},
    });
    if (!claimed) throw new HTTPError("Payment options changed. Refresh and retry.", 409);
  } else {
    await stopOnlineCheckout(entry);
  }
  return {cents: paymentAmount(entry)};
}

export async function settleDamageAtCounter(id: string, staff: string, raw: unknown) {
  const original = await getDamageCase(id);
  if (original?.settlement?.method === "counter") return syncReceipt(original);
  if (!original) throw new HTTPError("Damage case not found.", 404);
  const owners = await getDamageCases({transactionId: original.transactionId, paymentCaseIds: String(original._id)});
  const entry = owners.find((item) => !item.settlement?.paidAt);
  if (!entry) {
    const paid = owners.find((item) => item.settlement?.method === "counter");
    if (paid) return syncReceipt(paid);
    throw new HTTPError("Prepare this order for cash payment first.", 409);
  }
  const current = await paymentCases(entry);
  const receipt = current.find((item) => item._id.equals(entry._id) && item.settlement?.method === "counter");
  if (receipt) return syncReceipt(receipt);
  if (paymentSummary(current).due !== paymentAmount(entry)) throw new HTTPError("The damage balance changed. Refresh the order.", 409);
  id = String(entry._id);
  const cents = paymentAmount(entry);
  const input = inputObject(raw);
  if (!eligibleBalance(entry) || entry.onlinePayment?.state !== "closed" || input.cents !== cents ||
      (entry.rentalPenalty && entry.rentalPenalty.revision !== input.revision)) {
    throw new HTTPError("Prepare counter payment and confirm the full outstanding amount.", 409);
  }
  const settled = await changeDamageCase({_id: entry._id, paymentTotalCents: cents, onlineAttempt: entry.onlineAttempt,
    "onlinePayment.state": "closed", "settlement.paidAt": null}, {
    $set: {settlement: {method: "counter", cents, paidAt: new Date(), staff}},
  });
  const recorded = settled ?? await getDamageCase(id);
  if (recorded?.settlement?.method !== "counter") {
    throw new HTTPError("The payment was settled through another method.", 409);
  }
  await syncReceipt(recorded);
}


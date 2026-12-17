import assert from "node:assert/strict";
import {createHmac, randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import DamageRoutes from "../src/routes/DamageRoutes.ts";
import PaymongoRoutes from "../src/routes/PaymongoRoutes.ts";
import UserRoutes from "../src/routes/UserRoutes.ts";
import {DamageModel, DamagePhotoModel} from "../src/models/DamageModel.ts";
import {DamageOperationModel} from "../src/models/DamageOperationModel.ts";
import {OrderModel} from "../src/models/OrderModel.ts";
import {OutfitModel} from "../src/models/OutfitModel.ts";
import {RentModel} from "../src/models/RentModel.ts";
import {PaymentModel} from "../src/models/PaymentModel.ts";
import {UserModel} from "../src/models/UserModel.ts";

test("damage handling through the local API", async (t) => {
  const objectId = () => new mongoose.Types.ObjectId();
  const staff = objectId();
  const customer = objectId();
  const stranger = objectId();
  const tokenSecret = randomUUID();
  const webhookSecret = randomUUID();
  const originalFetch = globalThis.fetch;
  process.env.ACCESS_TOKEN_SECRET = tokenSecret;
  process.env.WEBHOOK_SECRET = webhookSecret;
  process.env.PAYMONGO_TEST_SECRET_KEY = "sk_test_local_fixture";
  process.env.CLIENT_URL = "http://localhost:3000";
  const app = express();
  app.use(cookieParser());
  app.use("/api/paymongo", express.raw({type: "application/json"}), PaymongoRoutes);
  app.use(express.json());
  app.use("/api/damage", DamageRoutes);
  app.use("/api/users", UserRoutes);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    await mongoose.connect(process.env.MORENA_DAMAGE_TEST_MONGO_URL ?? "mongodb://127.0.0.1:27017", {
      dbName: `morena_damage_test_${objectId()}`, serverSelectionTimeoutMS: 5000,
    });
    await Promise.all([DamageModel.init(), DamageOperationModel.init(), OutfitModel.init(), OrderModel.init(), RentModel.init()]);
    await UserModel.collection.insertMany([
      {_id: staff, role: "staff", email: "staff@example.test"},
      {_id: customer, role: "user", email: "customer@example.test"},
      {_id: stranger, role: "user", email: "stranger@example.test"},
    ]);

    const request = async (path, body, {user = staff, method = "POST", headers = {}} = {}) => {
      const token = jwt.sign({_id: String(user)}, tokenSecret);
      const response = await originalFetch(`http://127.0.0.1:${server.address().port}${path}`, {
        method, headers: {"Content-Type": "application/json", Cookie: `token=${token}`, ...headers},
        ...(body === undefined ? {} : {body: typeof body === "string" ? body : JSON.stringify(body)}),
      });
      return {status: response.status, body: response.headers.get("content-type")?.includes("application/json")
        ? await response.json() : Buffer.from(await response.arrayBuffer())};
    };
    const createOutfit = (name, stock) => OutfitModel.create({
      name, category: "Gown", description: name, fabricType: "Satin", price: 100, rentalPrice: 75,
      variants: [{color: "Blue", sizes: [{size: "S", stock}, {size: "M", stock: 9}]}],
    });
    const snapshot = (outfit, quantity) => ({
      outfitId: outfit.id, variantId: outfit.variants[0].id, name: outfit.name, category: outfit.category,
      outfitReferenceID: outfit.referenceID, size: "S", color: "Blue", quantity, price: 100, imageURL: "/gown.jpg",
    });
    const stockOf = async (outfit) => (await OutfitModel.findById(outfit.id)).variants[0].sizes[0].stock;
    const createPhoto = async (transactionId) => String((await DamagePhotoModel.create({
      transactionId, filedBy: staff, mime: "image/png", bytes: Buffer.from("local photo fixture"),
    }))._id);
    const path = (order, suffix) => `/api/damage/orders/${order.id}/${suffix}`;
    const changeStatus = (order, status, reason, user) =>
      request(`/api/users/orders/details/${order.id}/status`, {status, reason}, {method: "PATCH", user});
    const createPaidPayment = (order) => PaymentModel.create({orderID: order._id, status: "paid", totalAmount: order.totalAmount});
    const good = (unit) => ({itemIndex: 0, unit, damaged: false});
    const damage = (unit, photo, feeCents = 0) => ({
      itemIndex: 0, unit, damaged: true, photos: [photo], area: "Hem", description: "Torn seam",
      feeReason: "Repair the newly torn seam", feeCents,
    });

    await t.test("rental return releases only clear copies and records cash once", async () => {
      const outfit = await createOutfit("Rental stock", 3);
      const rent = await RentModel.create({
        userID: customer, items: [snapshot(outfit, 3)], totalAmount: 225, rentalDays: 5, status: "ready",
        securityDeposit: {type: "Cash", status: "Held", amount: 500},
      });
      await createPaidPayment(rent);
      assert.equal((await changeStatus(rent, "active")).status, 409);
      const before = await Promise.all([1, 2, 3].map(() => createPhoto(rent._id)));
      const handover = await request(path(rent, "handover"), {units: before.map((photo, index) => ({
        itemIndex: 0, unit: index + 1, photos: [photo], marks: index === 0 ? "Small mark on sleeve" : "",
      }))});
      assert.equal(handover.status, 200, JSON.stringify(handover.body));
      assert.equal((await changeStatus(rent, "active")).status, 200);
      assert.equal(await stockOf(outfit), 0);
      assert.equal((await changeStatus(rent, "returned")).status, 409);
      assert.equal((await changeStatus(rent, "cancelled", undefined, customer)).status, 409);
      const after = await createPhoto(rent._id);
      const inspected = {units: [damage(1, after, 70000), good(2), good(3)], expectedDepositCents: 50000};
      assert.equal((await request(path(rent, "return"), {...inspected, expectedDepositCents: 40000})).status, 409);
      const results = await Promise.all([request(path(rent, "return"), inspected), request(path(rent, "return"), inspected)]);
      for (const result of results) assert.equal(result.status, 204, JSON.stringify(result.body));
      assert.equal(await stockOf(outfit), 2);
      const completed = await RentModel.findById(rent.id).select("+damageDepositSettlement");
      assert.equal(completed.status, "returned");
      assert.equal(completed.damageDepositSettlement.returnedCents, 0);
      assert.equal(completed.securityDeposit.status, "Applied");

      const listed = await request(path(rent, "cases"), undefined, {user: customer, method: "GET"});
      assert.equal(listed.status, 200);
      assert.equal(listed.body.cases.length, 1);
      const [entry] = listed.body.cases;
      assert.match(entry.referenceID, new RegExp(`^DMG-${outfit.referenceID}-\\d+$`));
      assert.deepEqual(entry.beforePhotos, [before[0]]);
      assert.equal(entry.depositAppliedCents, 50000);
      assert.equal(entry.balanceCents, 20000);
      const inventoryCasePath = "/api/damage/inventory/cases";
      const due = await request(inventoryCasePath + "?source=rental-return&payment=due", undefined, {method: "GET"});
      assert.equal(due.status, 200, JSON.stringify(due.body));
      assert.deepEqual(due.body.cases.map(({id}) => id), [entry.id]);
      const notInventoryDamage = await request(inventoryCasePath + "?source=inventory&payment=due", undefined, {method: "GET"});
      assert.deepEqual(notInventoryDamage.body.cases, []);
      assert.equal((await request(`/api/damage/photos/${before[0]}`, undefined, {user: stranger, method: "GET"})).status, 404);
      assert.equal((await request(`/api/damage/photos/${before[0]}`, undefined, {user: customer, method: "GET"})).status, 200);
      const casePath = `/api/damage/cases/${entry.id}`;
      globalThis.fetch = async () => Response.json({errors: [{detail: "Unavailable in the fixture"}]}, {status: 503});
      try {
        assert.equal((await request(`${casePath}/checkout`, undefined)).status, 502);
      } finally {
        globalThis.fetch = originalFetch;
      }
      assert.equal((await request(`${casePath}/counter/prepare`, undefined)).status, 200);
      assert.equal((await request(`${casePath}/counter/confirm`, {cents: 10000})).status, 409);
      const paid = await Promise.all([1, 2].map(() => request(`${casePath}/counter/confirm`, {cents: 20000})));
      assert.deepEqual(paid.map(({status}) => status), [204, 204]);
      assert.equal((await DamageModel.findById(entry.id)).settlement.cents, 20000);
      const settled = await request(inventoryCasePath + "?source=rental-return&payment=settled", undefined, {method: "GET"});
      assert.equal(settled.status, 200, JSON.stringify(settled.body));
      assert.deepEqual(settled.body.cases.map(({id}) => id), [entry.id]);
      assert.equal((await request(`${casePath}/condition`, {condition: "retired"}, {method: "PATCH"})).status, 200);
      assert.equal((await request(`${casePath}/condition`, {condition: "retired"}, {method: "PATCH"})).status, 200);
      assert.equal(await stockOf(outfit), 2);
    });

    await t.test("received exchange keeps its replacement on hold until signed PayMongo confirmation", async () => {
      const outfit = await createOutfit("Purchased gown", 0);
      const replacement = await createOutfit("Exchange gown", 1);
      const order = await OrderModel.create({userID: customer, items: [snapshot(outfit, 1)], totalAmount: 100, status: "received"});
      await createPaidPayment(order);
      const before = await createPhoto(order._id);
      await OrderModel.updateOne({_id: order._id}, {$set: {
        handoverInspection: {evidence: [{itemIndex: 0, unit: 1, photos: [before]}], staff, recordedAt: new Date()},
      }});
      const requestPath = `/api/users/orders/details/${order.id}/exchanges`;
      const selected = await request(requestPath, {
        itemIndex: 0, outfitId: replacement.id, variantId: replacement.variants[0].id, size: "S",
      }, {user: customer});
      assert.ok(selected.status < 300, JSON.stringify(selected.body));
      const [exchange] = (await OrderModel.findById(order.id)).exchanges;
      const complete = () => request(`${requestPath}/${exchange.id}`, {decision: "complete"}, {method: "PATCH"});
      const inspected = {units: [damage(1, await createPhoto(order._id), 30000)]};
      const held = await request(path(order, `exchanges/${exchange.id}/inspection`), inspected);
      assert.equal(held.status, 204, JSON.stringify(held.body));
      assert.equal((await request(path(order, `exchanges/${exchange.id}/inspection`), inspected)).status, 204);
      assert.equal(await stockOf(replacement), 0);
      assert.equal(await stockOf(outfit), 0);
      assert.equal((await complete()).status, 409);
      const entry = await DamageModel.findOne({exchangeId: exchange._id});
      globalThis.fetch = async (_url, options) => {
        const payload = JSON.parse(options.body);
        assert.equal(payload.data.attributes.line_items[0].amount, 30000);
        assert.ok(options.headers["Idempotency-Key"]);
        return Response.json({data: {id: "cs_fixture", attributes: {checkout_url: "https://checkout.paymongo.com/fixture"}}});
      };
      try {
        assert.equal((await request(`/api/damage/cases/${entry.id}/checkout`, undefined, {user: stranger})).status, 403);
        assert.equal((await request(`/api/damage/cases/${entry.id}/checkout`, undefined, {user: customer})).status, 403);
        assert.equal((await request(`/api/damage/cases/${entry.id}/counter/prepare`, undefined)).status, 200);
        assert.equal((await request(`/api/damage/cases/${entry.id}/checkout`, undefined)).status, 200);
      } finally {
        globalThis.fetch = originalFetch;
      }
      const signedPayment = async (amount) => {
        const raw = JSON.stringify({data: {attributes: {
          type: "checkout_session.payment.paid", livemode: false, data: {id: "cs_fixture", attributes: {
            payments: [{id: "pay_fixture", attributes: {status: "paid", currency: "PHP", amount}}],
          }},
        }}});
        const timestamp = Math.floor(Date.now() / 1000);
        const signed = createHmac("sha256", webhookSecret).update(`${timestamp}.${raw}`).digest("hex");
        return request("/api/paymongo/webhook", raw, {headers: {"Paymongo-Signature": `t=${timestamp},te=${signed}`}});
      };
      assert.equal((await signedPayment(29999)).status, 409);
      assert.equal((await signedPayment(30000)).status, 200);
      assert.equal((await signedPayment(30000)).status, 200);
      assert.equal((await complete()).status, 409);
      assert.equal((await request(path(order, `exchanges/${exchange.id}/handover`), {
        units: [{itemIndex: 0, unit: 1, photos: [await createPhoto(order._id)]}],
      })).status, 204);
      assert.equal((await complete()).status, 204);
      assert.equal((await OrderModel.findById(order.id)).exchanges[0].status, "exchanged");
      assert.equal(await stockOf(replacement), 0);
    });

    await t.test("inventory reports substitute a spare or cancel with reasons without restoring damaged stock", async () => {
      const outfit = await createOutfit("Reserved gown", 1);
      const pickup = await OrderModel.create({userID: customer, items: [snapshot(outfit, 2)], totalAmount: 200, status: "reserved"});
      await PaymentModel.create({
        orderID: pickup._id, status: "pending", method: "cash",
        reservation: {requested: true, method: "cash", status: "approved", stockDeducted: true},
      });
      const report = async () => ({
        outfitId: outfit.id, variantId: outfit.variants[0].id, size: "S", reservation: pickup.referenceID,
        copySource: "reserved", area: "Sleeve", description: "Torn", photos: [await createPhoto()], requestId: randomUUID(),
      });
      const firstReport = await report();
      const first = await request("/api/damage/inventory", firstReport);
      assert.equal(first.status, 201, JSON.stringify(first.body));
      assert.equal(first.body.reservationOutcome, "substituted");
      assert.equal((await request("/api/damage/inventory", firstReport)).body.id, first.body.id);
      assert.equal(await stockOf(outfit), 0);
      const second = await request("/api/damage/inventory", await report());
      assert.equal(second.status, 201, JSON.stringify(second.body));
      assert.equal(second.body.reservationOutcome, "missing");
      assert.equal((await changeStatus(pickup, "ready")).status, 409);
      assert.equal((await changeStatus(pickup, "cancelled", "No spare", customer)).status, 403);
      assert.equal((await changeStatus(pickup, "cancelled")).status, 400);
      const cancellations = await Promise.all([1, 2].map(() => changeStatus(pickup, "cancelled", "No spare")));
      assert.ok(cancellations.some(({status}) => status === 200));
      assert.equal(await stockOf(outfit), 1);
      assert.equal((await OrderModel.findById(pickup.id).select("+cancellationReason")).cancellationReason, "No spare");
      const firstCasePath = `/api/damage/cases/${first.body.id}/condition`;
      const repairs = await Promise.all([1, 2].map(() => request(firstCasePath, {condition: "repaired"}, {method: "PATCH"})));
      assert.ok(repairs.some(({status}) => status === 200));
      assert.equal(await stockOf(outfit), 2);
    });

    await t.test("an available copy can be reported with no transaction", async () => {
      const outfit = await createOutfit("Stock inspection (sample)", 2);
      const body = {
        outfitId: outfit.id, variantId: outfit.variants[0].id, size: "S",
        copySource: "available", area: "Collar", description: "Damaged lining",
        photos: [await createPhoto()], requestId: randomUUID(),
      };
      const reports = await Promise.all([1, 2].map(() => request("/api/damage/inventory", body)));
      assert.deepEqual(reports.map(({status}) => status), [201, 201]);
      assert.equal(reports[0].body.id, reports[1].body.id);
      assert.equal(reports[0].body.feeCents, 0);
      assert.equal(reports[0].body.transactionId, undefined);
      assert.equal(await stockOf(outfit), 1);

      const casesPath = "/api/damage/inventory/cases";
      const filters = new URLSearchParams({search: "Stock inspection (sample)", page: "999"});
      const held = await request(`${casesPath}?${filters}`, undefined, {method: "GET"});
      assert.equal(held.status, 200, JSON.stringify(held.body));
      assert.equal(held.body.cases.length, 1);
      assert.equal(held.body.cases[0].condition, "held");
      assert.equal(held.body.page, 1);
      const noPenalty = await request(casesPath + "?source=inventory&payment=no-penalty", undefined, {method: "GET"});
      assert.ok(noPenalty.body.cases.some(({id}) => id === reports[0].body.id));
      assert.equal((await request(casesPath + "?payment=unknown", undefined, {method: "GET"})).status, 400);
      assert.equal((await request(casesPath, undefined, {method: "GET", user: customer})).status, 403);

      const retired = await request(`/api/damage/cases/${reports[0].body.id}/condition`, {condition: "retired"}, {method: "PATCH"});
      assert.equal(retired.status, 200);
      const history = await request(`${casesPath}?${filters}`, undefined, {method: "GET"});
      assert.equal(history.body.cases[0].condition, "retired");
      filters.set("condition", "held");
      const filtered = await request(`${casesPath}?${filters}`, undefined, {method: "GET"});
      assert.deepEqual(filtered.body.cases, []);
    });

    await t.test("two penalties share one deposit and unused cash requires confirmation", async () => {
      const outfit = await createOutfit("Shared deposit", 2);
      const rent = await RentModel.create({
        userID: customer, items: [snapshot(outfit, 2)], totalAmount: 150, rentalDays: 5, status: "ready",
        securityDeposit: {type: "Cash", status: "Held", amount: 500},
      });
      await createPaidPayment(rent);
      const units = await Promise.all([1, 2].map(async (unit) => ({
        itemIndex: 0, unit, photos: [await createPhoto(rent._id)], marks: "",
      })));
      assert.equal((await request(path(rent, "handover"), {units})).status, 200);
      assert.equal((await changeStatus(rent, "active")).status, 200);
      const inspection = {expectedDepositCents: 50000, units: [
        damage(1, await createPhoto(rent._id), 15000),
        damage(2, await createPhoto(rent._id), 25000),
      ]};
      assert.equal((await request(path(rent, "return"), inspection)).status, 400);
      const result = await request(path(rent, "return"), {...inspection, confirmDepositReturned: true});
      assert.equal(result.status, 204, JSON.stringify(result.body));
      const cases = await DamageModel.find({transactionId: rent._id});
      assert.equal(cases.length, 2);
      assert.ok(cases.every((entry) => entry.inspectionBalanceCents === 0 && entry.inspectionDepositCents === 40000));
      assert.ok(cases.every((entry) => entry.depositAppliedCents === 0));
      const saved = await RentModel.findById(rent.id).select("+damageDepositSettlement");
      assert.equal(saved.damageDepositSettlement.returnedCents, 10000);
    });

    await t.test("one counter payment settles both fees after one order deduction", async () => {
      const outfit = await createOutfit("Combined payment", 2);
      const rent = await RentModel.create({
        userID: customer, items: [snapshot(outfit, 2)], totalAmount: 150, rentalDays: 5, status: "ready",
        securityDeposit: {type: "Cash", status: "Held", amount: 500},
      });
      await createPaidPayment(rent);
      const units = await Promise.all([1, 2].map(async (unit) => ({
        itemIndex: 0, unit, photos: [await createPhoto(rent._id)], marks: "",
      })));
      assert.equal((await request(path(rent, "handover"), {units})).status, 200);
      assert.equal((await changeStatus(rent, "active")).status, 200);
      const result = await request(path(rent, "return"), {expectedDepositCents: 50000, units: [
        damage(1, await createPhoto(rent._id), 40000),
        damage(2, await createPhoto(rent._id), 30000),
      ]});
      assert.equal(result.status, 204);
      const cases = await DamageModel.find({transactionId: rent._id});
      assert.equal(cases.length, 2);
      const base = "/api/damage/cases/" + cases[0].id + "/counter/";
      assert.equal((await request(base + "prepare", {cents: 20000})).status, 200);
      assert.equal((await request(base + "confirm", {cents: 10000})).status, 409);
      assert.equal((await request(base + "confirm", {cents: 20000})).status, 204);
      const settled = await DamageModel.find({transactionId: rent._id});
      assert.ok(settled.every((item) => item.settlement.method === "counter"));
      assert.equal(settled.reduce((sum, item) => sum + item.settlement.cents, 0), 20000);
    });

    await t.test("legacy rentals can report damage without creating a customer charge", async () => {
      const outfit = await createOutfit("Legacy rental", 0);
      const rent = await RentModel.create({
        userID: customer, items: [snapshot(outfit, 1)], totalAmount: 75, rentalDays: 5, status: "active",
      });
      const after = await createPhoto(rent._id);
      assert.equal((await request(path(rent, "return"), {units: [damage(1, after, 30000)]})).status, 409);
      assert.equal((await request(path(rent, "return"), {units: [damage(1, after)]})).status, 204);
      const entry = await DamageModel.findOne({transactionId: rent._id});
      assert.equal(entry.feeCents, 0);
      assert.equal(await stockOf(outfit), 0);
    });
  } finally {
    server.close();
    if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import {OrderModel} from "../src/models/OrderModel.ts";
import {OutfitModel} from "../src/models/OutfitModel.ts";
import {PaymentModel} from "../src/models/PaymentModel.ts";
import {UserModel} from "../src/models/UserModel.ts";
import {exchangeRepo} from "../src/repositories/ExchangeRepository.ts";
import {handleExchange, expirePendingExchangeRequestsService} from "../src/services/exchange.service.ts";

test("purchase exchanges persist stock and workflow changes in local MongoDB", async (t) => {
  const dbName = `morena_exchange_test_${new mongoose.Types.ObjectId()}`;
  try {
    await mongoose.connect(process.env.MORENA_TEST_MONGO_URL ?? "mongodb://127.0.0.1:27017", {dbName, serverSelectionTimeoutMS: 5000});
    const owner = new mongoose.Types.ObjectId();
    const staff = new mongoose.Types.ObjectId();
    await UserModel.collection.insertOne({_id: staff, role: "staff"});

    async function fixture({held = true, status = "cancelled", paymentStatus = "paid"} = {}) {
      const createOutfit = (name, stock) => OutfitModel.create({
        name, stock, category: "Gown", description: name, fabricType: "Satin", price: 100,
        variants: [{color: "Blue", sizes: [{size: "S", stock}, {size: "M", stock: 9}]}],
      });
      const original = await createOutfit("Original", held ? 0 : 2);
      const replacement = await createOutfit("Replacement", 3);
      const item = {
        outfitId: original.id, variantId: original.variants[0].id, name: original.name,
        color: "Blue", size: "S", category: "Gown", quantity: 2, price: 100, imageURL: "/original.jpg",
      };
      const order = await OrderModel.create({
        userID: owner, items: [item], totalAmount: 200, status, exchangeOriginalStockHeld: held,
      });
      const payment = await PaymentModel.create({orderID: order._id, status: paymentStatus, totalAmount: 200});
      await OrderModel.updateOne({_id: order._id}, {$set: {paymentID: payment._id}});

      const target = {itemIndex: 0, outfitId: replacement.id, variantId: replacement.variants[0].id, size: "S"};
      const read = () => OrderModel.findById(order.id);
      const request = (quantity, user = owner) => handleExchange(order.id, String(user), {...target, quantity});
      const review = (id, decision = "complete", input = {}, user = staff) =>
        handleExchange(order.id, String(user), {decision, ...input}, id);
      const stocks = async () => {
        const records = await Promise.all([original, replacement].map(outfit => OutfitModel.findById(outfit.id)));
        return records.map(outfit => outfit.variants[0].sizes.map(size => size.stock));
      };
      return {order, replacement, target, read, request, review, stocks};
    }

    await t.test("request holds inventory steady, completion moves exact quantities, retries do not move stock", async () => {
      const f = await fixture();
      await f.request(1);
      const first = (await f.read()).exchanges[0];
      assert.equal(first.status, "requested");
      assert.deepEqual(await f.stocks(), [[0, 9], [3, 9]]);
      await f.review(first.id);
      assert.deepEqual(await f.stocks(), [[1, 9], [2, 9]]);
      assert.equal((await f.read()).status, "cancelled");
      await assert.rejects(() => f.review(first.id), /No pending exchange/);
      await f.request(1);
      await f.review((await f.read()).exchanges[1].id);
      const complete = await f.read();
      assert.equal(complete.status, "exchanged");
      assert.equal(complete.exchangeOriginalStockHeld, false);
      assert.ok(complete.exchanges.every(entry => entry.restocked && entry.referenceID && entry.reviewedBy.equals(staff)));
      assert.deepEqual(await f.stocks(), [[2, 9], [1, 9]]);
    });

    await t.test("completion does not restock an original that was already released", async () => {
      const f = await fixture({held: false});
      await f.request(2);
      await f.review((await f.read()).exchanges[0].id);
      assert.equal((await f.read()).exchanges[0].restocked, false);
      assert.deepEqual(await f.stocks(), [[2, 9], [1, 9]]);
    });

    await t.test("decline after partial completion releases only the remaining original", async () => {
      const f = await fixture();
      await f.request(1);
      await f.review((await f.read()).exchanges[0].id);
      await f.request(1);
      const id = (await f.read()).exchanges[1].id;
      await assert.rejects(() => f.review(id, "decline", {reason: ""}), /Enter a reason/);
      await f.review(id, "decline", {reason: "Customer declined pickup"});
      assert.equal((await f.read()).exchanges[1].status, "declined");
      assert.equal((await f.read()).exchangeOriginalStockHeld, false);
      assert.deepEqual(await f.stocks(), [[2, 9], [2, 9]]);
    });

    await t.test("expiry releases held stock once and marks the request declined", async () => {
      const f = await fixture();
      await f.request(1);
      const now = new Date(Date.now() + 25 * 60 * 60 * 1000);
      assert.equal(await expirePendingExchangeRequestsService(now), 1);
      assert.equal(await expirePendingExchangeRequestsService(now), 0);
      assert.match((await f.read()).exchanges[0].reason, /expired/);
      assert.deepEqual(await f.stocks(), [[2, 9], [3, 9]]);
    });

    await t.test("rejects invalid eligibility, ownership, quantity, staff role and unavailable stock", async () => {
      const unpaid = await fixture({paymentStatus: "pending"});
      await assert.rejects(() => unpaid.request(1), /fully paid/);
      const active = await fixture({status: "ready"});
      await assert.rejects(() => active.request(1), /Only received or cancelled/);
      const f = await fixture();
      await assert.rejects(() => f.request(1, staff), /Purchase not found/);
      await assert.rejects(() => f.request(3), /exceeds/);
      await f.request(2);
      const id = (await f.read()).exchanges[0].id;
      await assert.rejects(() => f.review(id, "complete", {}, owner), /Staff access/);
      await OutfitModel.updateOne({_id: f.replacement._id}, {$set: {"variants.0.sizes.0.stock": 1}});
      await assert.rejects(() => f.review(id), /no longer available/);
      assert.equal((await f.read()).exchanges[0].status, "requested");
      assert.deepEqual(await f.stocks(), [[0, 9], [1, 9]]);
      await f.review(id, "decline", {reason: "Unavailable"});
    });

    await t.test("rolls back both inventory movements when the order save conflicts", async (t) => {
      const f = await fixture();
      await f.request(2);
      const id = (await f.read()).exchanges[0].id;
      const save = t.mock.method(exchangeRepo, "saveOrder", async () => false);
      try {
        await assert.rejects(() => f.review(id), /order changed/);
        assert.equal((await f.read()).exchanges[0].status, "requested");
        assert.deepEqual(await f.stocks(), [[0, 9], [3, 9]]);
      } finally {
        save.mock.restore();
      }
    });
  } finally {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) {
      await mongoose.connection.dropDatabase();
    }
    await mongoose.disconnect();
  }
});

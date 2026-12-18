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

    async function fixture({held = true, status = "cancelled", paymentStatus = "paid", twoOutfits = false, quantity = 2} = {}) {
      const createOutfit = (name, stock) => OutfitModel.create({
        name, stock, category: "Gown", description: name, fabricType: "Satin", price: 100,
        variants: [{color: "Blue", sizes: [{size: "S", stock}, {size: "M", stock: 9}]}],
      });
      const original = await createOutfit("Original", held ? 0 : quantity);
      const replacement = await createOutfit("Replacement", 3);
      const item = {
        outfitId: original.id, variantId: original.variants[0].id, name: original.name,
        color: "Blue", size: "S", category: "Gown", quantity, price: 100, imageURL: "/original.jpg",
      };
      const items = [item];
      if (twoOutfits) {
        const other = await createOutfit("Other original", held ? 0 : 1);
        items.push({...item, name: other.name, outfitId: other.id, variantId: other.variants[0].id, quantity: 1});
      }
      const totalAmount = items.reduce((total, item) => total + item.quantity * item.price, 0);
      const order = await OrderModel.create({
        userID: owner, items, totalAmount, status, exchangeOriginalStockHeld: held,
      });
      const payment = await PaymentModel.create({orderID: order._id, status: paymentStatus, totalAmount});
      await OrderModel.updateOne({_id: order._id}, {$set: {paymentID: payment._id}});

      const target = {itemIndex: 0, outfitId: replacement.id, variantId: replacement.variants[0].id, size: "S"};
      const read = () => OrderModel.findById(order.id);
      const request = (quantity, user = owner, itemIndex = 0) =>
        handleExchange(order.id, String(user), {...target, itemIndex, quantity});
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
      await f.request(2);
      const first = (await f.read()).exchanges[0];
      assert.equal(first.status, "requested");
      assert.deepEqual(await f.stocks(), [[0, 9], [3, 9]]);
      await f.review(first.id);
      await assert.rejects(() => f.review(first.id), /Only received or cancelled/);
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
      const f = await fixture({twoOutfits: true});
      await f.request(1);
      await f.review((await f.read()).exchanges[0].id);
      await assert.rejects(() => f.request(2), /already been requested/);
      await f.request(1, owner, 1);
      const id = (await f.read()).exchanges[1].id;
      await assert.rejects(() => f.review(id, "decline", {reason: ""}), /Enter a reason/);
      await f.review(id, "decline", {reason: "Customer declined pickup"});
      assert.equal((await f.read()).exchanges[1].status, "declined");
      assert.equal((await f.read()).exchangeOriginalStockHeld, false);
      assert.deepEqual(await f.stocks(), [[2, 9], [2, 9]]);
    });

    await t.test("a received order can request the remaining two copies after requesting one of three", async () => {
      const f = await fixture({status: "received", held: false, quantity: 3});
      await f.request(1);
      await assert.rejects(() => f.request(3), /already been requested/);
      await f.request(2);
      await assert.rejects(() => f.request(1), /already been requested/);
      assert.deepEqual((await f.read()).exchanges.map(({replacement}) => replacement.quantity), [1, 2]);
    });

    await t.test("a decline still counts the requested copy and leaves other garments eligible", async () => {
      const f = await fixture({twoOutfits: true, quantity: 3});
      await f.request(1);
      await f.review((await f.read()).exchanges[0].id, "decline", {reason: "Customer declined pickup"});
      await assert.rejects(() => f.request(3), /already been requested/);
      await f.request(2);
      await assert.rejects(() => f.request(1), /already been requested/);
      await f.request(1, owner, 1);
      assert.deepEqual((await f.read()).exchanges.map(({itemIndex, status}) => [itemIndex, status]),
        [[0, "declined"], [0, "requested"], [1, "requested"]]);
    });

    await t.test("expiry releases held stock once and marks the request declined", async () => {
      const f = await fixture();
      await f.request(1);
      const now = new Date();
      await OrderModel.updateOne({_id: f.order._id}, {
        $set: {"exchanges.0.requestedAt": new Date(now.getTime() - 25 * 60 * 60 * 1000)},
      });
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

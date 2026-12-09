import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import {OrderModel} from "../src/models/OrderModel.ts";
import {OutfitModel} from "../src/models/OutfitModel.ts";
import {UserModel} from "../src/models/UserModel.ts";
import {exchangeRepo} from "../src/repositories/ExchangeRepository.ts";
import {handleExchange} from "../src/services/exchange.service.ts";

test("same-category purchase exchanges preserve receipts and complete each unit once", async t => {
  const owner = String(new mongoose.Types.ObjectId());
  const staff = String(new mongoose.Types.ObjectId());
  const outfits = ["Original", "Replacement"].map(name => new OutfitModel({
    name, price: 100, category: "Gown", variants: [{color: "blue", sizes: [{size: "S", stock: 2}]}],
  }));
  const [original, replacement] = outfits;
  const item = {name: original.name, outfitId: original.id, variantId: original.variants[0].id,
    color: "blue", size: "S", category: "Gown", price: 100, quantity: 2, imageURL: "example.jpg"};
  const order = new OrderModel({referenceID: "ORD-TEST", userID: owner, status: "ready", items: [item], totalAmount: 200});
  const input = {itemIndex: 0, outfitId: replacement.id, variantId: replacement.variants[0].id, size: "S"};
  const purchase = {status: "pending"};
  t.mock.method(exchangeRepo, "order", async () => order);
  t.mock.method(exchangeRepo, "outfit", async id => outfits.find(o => o.id === id));
  t.mock.method(exchangeRepo, "payment", async () => purchase);
  const notifications = t.mock.method(exchangeRepo, "notify", async () => {});
  t.mock.method(UserModel, "exists", async filter => filter._id === staff);
  t.mock.method(exchangeRepo, "saveOrder", async () => {});
  const appliedStockChanges = new Set();
  t.mock.method(exchangeRepo, "changeStock", async (item, change, operationId) => {
    if (appliedStockChanges.has(operationId)) return true;
    const outfit = outfits.find(o => o.id === item.outfitId);
    const stock = outfit?.variants.id(item.variantId)?.sizes.find(s => s.size === item.size);
    if (!stock || stock.stock + change < 0) return false;
    stock.stock += change;
    appliedStockChanges.add(operationId);
    return true;
  });
  const request = () => handleExchange(order.referenceID, owner, input);
  const review = (decision, options, user = staff) => handleExchange(order.referenceID, user,
    {decision, ...options}, order.exchanges.at(-1).id);

  await assert.rejects(request, /fully paid/);
  purchase.status = "paid";
  order.status = "exchanged";
  await assert.rejects(request, /already been exchanged/);
  assert.equal(order.exchanges.length, 0);
  assert.equal(notifications.mock.callCount(), 0);
  for (const status of ["pending", "reserved", "ready", "received", "cancelled"]) {
    order.status = status;
    replacement.price = 80;
    await request();
    assert.equal(order.exchanges.at(-1).replacement.price, 80);
    await review("decline", {reason: "Customer chose another replacement"});
  }
  order.status = "ready";
  await assert.rejects(() => handleExchange(order.referenceID, staff, input), /not found/);
  replacement.category = "Barong";
  await assert.rejects(request, /same category/);
  replacement.category = "Gown";
  replacement.price = 150;
  await request();
  await assert.rejects(request, /already has an exchange/);
  await assert.rejects(() => review("complete", {restock: false}, owner), /Staff access/);
  order.status = "ready"; // A pre-pickup request saved under the previous policy.
  await assert.rejects(() => review("complete", {restock: false}), /Record pickup/);
  await review("decline", {reason: "Item unavailable at handover"});
  assert.equal(order.exchanges.at(-1).status, "declined");
  order.status = "cancelled";
  await request();
  const stock = replacement.variants[0].sizes[0];
  stock.stock = 0;
  await assert.rejects(() => review("complete", {restock: true}), /no longer available/);
  assert.equal(order.exchanges.at(-1).status, "requested");
  stock.stock = 2;
  replacement.category = "Barong";
  await assert.rejects(() => review("complete", {restock: false}), /original category/);
  replacement.category = "Gown";
  assert.equal(order.exchanges.at(-1).replacement.price, 150);
  await assert.rejects(() => review("complete", {restock: true}), /exact amount/);
  await review("complete", {restock: true, settlementCents: 5000});
  assert.equal(order.exchanges.at(-1).settlementCents, 5000);
  assert.equal(order.status, "cancelled");
  await assert.rejects(() => review("complete", {restock: true}), /No pending exchange/);
  replacement.price = 80;
  await request();
  await review("complete", {restock: false, settlementCents: -2000});
  assert.equal(order.exchanges.at(-1).settlementCents, -2000);
  assert.equal(order.status, "exchanged");
  assert.equal(stock.stock, 0);
  assert.equal(original.variants[0].sizes[0].stock, 2);
  assert.equal(order.items[0].outfitId, original.id);
  assert.equal(order.totalAmount, 200);
  assert.equal(notifications.mock.callCount(), 8);
});

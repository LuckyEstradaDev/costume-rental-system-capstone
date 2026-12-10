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
    color: "blue", size: "S", category: "Gown", price: 100, quantity: 3, imageURL: "example.jpg"};
  const order = new OrderModel({referenceID: "ORD-TEST", userID: owner, status: "ready", items: [item], totalAmount: 300});
  const input = {itemIndex: 0, outfitId: replacement.id, variantId: replacement.variants[0].id, size: "S"};
  const purchase = {status: "pending"};
  t.mock.method(exchangeRepo, "order", async () => order);
  t.mock.method(exchangeRepo, "outfit", async id => outfits.find(o => o.id === id));
  t.mock.method(exchangeRepo, "payment", async () => purchase);
  const notifications = t.mock.method(exchangeRepo, "notify", async () => {});
  t.mock.method(UserModel, "exists", async filter => filter._id === staff);
  t.mock.method(exchangeRepo, "saveOrder", async () => true);
  t.mock.method(exchangeRepo, "changeStock", async (outfitId, variantId, size, change) => {
    const outfit = outfits.find(o => o.id === outfitId);
    const stock = outfit?.variants.id(variantId)?.sizes.find(s => s.size === size);
    if (!stock || stock.stock + change < 0) return false;
    stock.stock += change;
    return true;
  });
  const request = (quantity) => handleExchange(order.referenceID, owner, {...input, quantity});
  const review = (decision, options, user = staff) => handleExchange(order.referenceID, user,
    {decision, ...options}, order.exchanges.at(-1).id);

  await assert.rejects(request, /cancelled purchases/);
  order.status = "cancelled";
  await assert.rejects(request, /fully paid/);
  purchase.status = "paid";
  for (const status of ["pending", "reserved", "ready", "received", "exchanged"]) {
    order.status = status;
    await assert.rejects(request, /cancelled purchases/);
  }
  assert.equal(order.exchanges.length, 0);
  assert.equal(notifications.mock.callCount(), 0);
  order.status = "cancelled";
  for (const quantity of [-1, 0, 1.5, "2"]) {
    await assert.rejects(() => request(quantity), /Invalid replacement selection/);
  }
  await assert.rejects(() => request(4), /still eligible/);
  await assert.rejects(() => request(3), /enough stock/);
  assert.equal(order.exchanges.length, 0);
  await assert.rejects(() => handleExchange(order.referenceID, staff, input), /not found/);
  replacement.category = "Barong";
  await assert.rejects(request, /same category/);
  replacement.category = "Gown";
  replacement.price = 150;
  await request();
  await assert.rejects(() => review("complete", {restock: false}, owner), /Staff access/);
  for (const status of ["ready", "received"]) {
    order.status = status; // Simulate a pending request saved under the previous policy.
    await assert.rejects(() => review("complete", {restock: false}), /cancelled purchases/);
    assert.equal(order.exchanges.at(-1).status, "requested");
  }
  await review("decline", {reason: "Item unavailable at handover"});
  assert.equal(order.exchanges.at(-1).status, "declined");
  order.status = "cancelled";
  await request();
  const stock = replacement.variants[0].sizes[0];
  stock.stock = 0;
  await assert.rejects(() => review("complete", {restock: true}), /no longer available/);
  assert.equal(order.exchanges.at(-1).status, "requested");
  stock.stock = 3;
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
  const batch = (selections, replacements) =>
    handleExchange(order.referenceID, owner, {selections, replacements});
  const saveOrder = exchangeRepo.saveOrder;
  const savedBeforeBatch = saveOrder.mock.callCount();
  await assert.rejects(() => batch([{itemIndex: 0, quantity: 2}], [{...input, quantity: 1}]), /every selected unit/);
  assert.equal(saveOrder.mock.callCount(), savedBeforeBatch);
  assert.equal(order.exchanges.filter((entry) => entry.status === "requested").length, 0);
  await batch([{itemIndex: 0, quantity: 2}], [{...input, quantity: 1}, {...input, quantity: 1}]);
  const pending = order.exchanges.filter((entry) => entry.status === "requested");
  assert.equal(pending.length, 1);
  assert.equal(pending[0].replacement.quantity, 2);
  assert.equal(original.variants[0].sizes[0].stock, 2);
  order.exchangeOriginalStockHeld = true;
  await review("complete", {settlementCents: -4000});
  assert.equal(order.exchanges.at(-1).settlementCents, -4000);
  assert.equal(order.status, "exchanged");
  assert.equal(stock.stock, 0);
  assert.equal(original.variants[0].sizes[0].stock, 4);
  assert.equal(order.items[0].outfitId, original.id);
  assert.equal(order.totalAmount, 300);
  assert.equal(notifications.mock.callCount(), 3);
});

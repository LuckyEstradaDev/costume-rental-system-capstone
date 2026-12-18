import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import {OrderModel} from "../src/models/OrderModel.ts";
import {OutfitModel} from "../src/models/OutfitModel.ts";
import {UserModel} from "../src/models/UserModel.ts";
import {exchangeRepo} from "../src/repositories/ExchangeRepository.ts";
import {handleExchange, expirePendingExchangeRequestsService} from "../src/services/exchange.service.ts";

function outfit(name, price, stock = 2, category = "Gown") {
  return new OutfitModel({name, price, category, variants: [{color: "blue", sizes: [{size: "S", stock}]}]});
}

test("cancelled fully paid exchanges require collection only for a price increase", async t => {
  const owner = String(new mongoose.Types.ObjectId());
  const staff = String(new mongoose.Types.ObjectId());
  const original = outfit("Original", 100, 0);
  const otherOriginal = outfit("Other original", 100, 0);
  const replacement = outfit("Replacement", 120, 3);
  const item = {name: original.name, outfitId: original.id, variantId: original.variants[0].id, color: "blue", size: "S", category: "Gown", price: 100, quantity: 2, imageURL: "x.jpg"};
  const otherItem = {...item, name: otherOriginal.name, outfitId: otherOriginal.id, variantId: otherOriginal.variants[0].id};
  let order = new OrderModel({referenceID: "ORD-EX", userID: owner, status: "cancelled",
    items: [item, otherItem], totalAmount: 400, exchangeOriginalStockHeld: true});
  const payment = {status: "paid"};
  const lowerPriced = outfit("Lower-priced replacement", 80);
  const outfits = [original, otherOriginal, replacement, lowerPriced];
  t.mock.method(exchangeRepo, "order", async () => order);
  t.mock.method(exchangeRepo, "ordersWithPendingExchanges", async () => [order]);
  t.mock.method(exchangeRepo, "outfit", async id => outfits.find(o => o.id === String(id)));
  t.mock.method(exchangeRepo, "payment", async () => payment);
  t.mock.method(exchangeRepo, "notify", async () => {});
  t.mock.method(UserModel, "exists", async filter => filter._id === staff);
  t.mock.method(exchangeRepo, "saveOrder", async () => { order.__v = (order.__v ?? 0) + 1; return true; });
  t.mock.method(exchangeRepo, "restoreHeldStock", async ({items}) => {
    for (const it of items) {
      const src = outfits.find(o => o.id === String(it.outfitId)) ?? original;
      const row = src.variants.find(v => String(v._id) === String(it.variantId))?.sizes.find(s => s.size === it.size);
      if (row) row.stock += it.quantity;
    }
  });
  t.mock.method(exchangeRepo, "changeStock", async (outfitId, variantId, size, change) => {
    const o = outfits.find(x => x.id === String(outfitId));
    const row = o?.variants.find(v => String(v._id) === String(variantId))?.sizes.find(s => s.size === size);
    if (!row || row.stock + change < 0) return false;
    row.stock += change; return true;
  });

  const request = (body) => handleExchange(order.referenceID, owner, body);
  const review = (decision, body={}, user = staff) => handleExchange(order.referenceID, user, {decision, ...body}, order.exchanges.at(-1).id);

  original.variants[0].sizes.push({size: "M", stock: 1});
  await assert.rejects(() => request({itemIndex:0,outfitId:original.id,variantId:original.variants[0].id,size:"M",quantity:1}), /different outfit/);

  await request({itemIndex:0,outfitId:lowerPriced.id,variantId:lowerPriced.variants[0].id,size:"S",quantity:1});
  assert.equal(order.exchanges.at(-1).status, "requested");
  const requestSameOutfit = (quantity = 1) => request({
    itemIndex: 0, outfitId: replacement.id, variantId: replacement.variants[0].id, size: "S", quantity,
  });
  await assert.rejects(() => requestSameOutfit(2), /already been requested/);

  await review("decline", {reason:"No pickup"});
  assert.equal(order.exchanges.at(-1).status, "declined");
  assert.equal(order.exchangeOriginalStockHeld, false);
  assert.equal(original.variants[0].sizes[0].stock, 2);
  await assert.rejects(() => requestSameOutfit(2), /already been requested/);
  await requestSameOutfit();
  await assert.rejects(requestSameOutfit, /already been requested/);
  await request({itemIndex: 1, outfitId: replacement.id, variantId: replacement.variants[0].id, size: "S"});
  assert.equal(order.exchanges[2].itemIndex, 1);
  assert.equal(order.exchanges[2].status, "requested");

  order = new OrderModel({referenceID: "ORD-EX-BATCH", userID: owner, status: "cancelled",
    items: [item], totalAmount: 200, exchangeOriginalStockHeld: true});
  original.variants[0].sizes[0].stock = 0;
  await request({selections:[{itemIndex:0,quantity:2}], replacements:[{itemIndex:0,outfitId:replacement.id,variantId:replacement.variants[0].id,size:"S",quantity:2}]});
  await assert.rejects(() => review("complete", {collectedDifferenceCents: 2000}), /full price difference/);
  assert.equal(replacement.variants[0].sizes[0].stock, 3);
  await review("complete", {collectedDifferenceCents: 4000});
  assert.equal(order.exchanges.at(-1).settlementCents, 4000);
  assert.equal(order.status, "exchanged");
  assert.equal(order.exchangeOriginalStockHeld, false);
  assert.equal(replacement.variants[0].sizes[0].stock, 1);
  assert.equal(original.variants[0].sizes[0].stock, 2);

  const lowerOrder = new OrderModel({
    referenceID: "ORD-LOWER", userID: owner, status: "cancelled", items: [item], totalAmount: 200,
  });
  exchangeRepo.order.mock.mockImplementation(async () => lowerOrder);
  await handleExchange(lowerOrder.referenceID, owner, {
    itemIndex: 0, outfitId: lowerPriced.id, variantId: lowerPriced.variants[0].id, size: "S",
  });
  const lowerExchange = lowerOrder.exchanges[0];
  await handleExchange(lowerOrder.referenceID, staff, {decision: "complete"}, lowerExchange.id);
  assert.equal(lowerExchange.status, "exchanged");
  assert.equal(lowerExchange.settlementCents, 0);

  const o2 = new OrderModel({referenceID:"ORD-EX2", userID: owner, status:"cancelled", items:[item], totalAmount:200, exchangeOriginalStockHeld:true,
    exchanges:[{itemIndex:0, replacement:{outfitId:replacement.id,variantId:replacement.variants[0].id,size:"S",quantity:1,name:"Replacement",color:"blue",category:"Gown",price:100,imageURL:"x.jpg"}, status:"requested", requestedAt:new Date(Date.now()-25*60*60*1000)}]});
  exchangeRepo.order.mock.mockImplementation(async () => o2);
  exchangeRepo.ordersWithPendingExchanges.mock.mockImplementation(async () => [o2]);
  exchangeRepo.saveOrder.mock.mockImplementation(async () => { o2.__v = (o2.__v ?? 0) + 1; return true; });
  const expiredCount = await expirePendingExchangeRequestsService(new Date());
  assert.equal(expiredCount, 1);
  assert.equal(o2.exchanges[0].status, "declined");
  assert.equal(o2.exchangeOriginalStockHeld, false);
});

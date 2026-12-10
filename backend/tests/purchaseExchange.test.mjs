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

test("cancelled fully-paid same-price exchange flow", async t => {
  const owner = String(new mongoose.Types.ObjectId());
  const staff = String(new mongoose.Types.ObjectId());
  const original = outfit("Original", 100, 0);
  const replacement = outfit("Replacement", 120, 3);
  const sameOutfitDifferentSize = new OutfitModel({name:"Original", price:100, category:"Gown", variants:[{color:"blue", sizes:[{size:"S", stock:0},{size:"M", stock:1}]}]});
  const item = {name: original.name, outfitId: original.id, variantId: original.variants[0].id, color: "blue", size: "S", category: "Gown", price: 100, quantity: 2, imageURL: "x.jpg"};
  const order = new OrderModel({referenceID: "ORD-EX", userID: owner, status: "cancelled", items: [item], totalAmount: 200, exchangeOriginalStockHeld: true});
  const payment = {status: "paid"};
  const outfits = [original, replacement, sameOutfitDifferentSize];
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

  await assert.rejects(() => request({itemIndex:0,outfitId:replacement.id,variantId:replacement.variants[0].id,size:"S",quantity:1}), /same price/);
  replacement.price = 100;
  await assert.rejects(() => request({itemIndex:0,outfitId:original.id,variantId:original.variants[0].id,size:"S",quantity:1}), /different size or outfit/);

  await request({itemIndex:0,outfitId:sameOutfitDifferentSize.id,variantId:sameOutfitDifferentSize.variants[0].id,size:"M",quantity:1});
  assert.equal(order.exchanges.at(-1).status, "requested");

  await review("decline", {reason:"No pickup"});
  assert.equal(order.exchanges.at(-1).status, "declined");
  assert.equal(order.exchangeOriginalStockHeld, false);
  assert.equal(original.variants[0].sizes[0].stock, 2);

  order.exchangeOriginalStockHeld = true;
  original.variants[0].sizes[0].stock = 0;
  await request({selections:[{itemIndex:0,quantity:2}], replacements:[{itemIndex:0,outfitId:replacement.id,variantId:replacement.variants[0].id,size:"S",quantity:2}]});
  await review("complete", {});
  assert.equal(order.status, "exchanged");
  assert.equal(order.exchangeOriginalStockHeld, false);
  assert.equal(replacement.variants[0].sizes[0].stock, 1);
  assert.equal(original.variants[0].sizes[0].stock, 2);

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

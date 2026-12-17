"use client";
import {createContext, useContext} from "react";
import type {IOutfit} from "@/features/admin-dashboard/inventory-tab/types/IOutfit";
import type {PurchaseExchange} from "./components/PurchaseExchanges";
import type {IOrder} from "../buy/types/IOrder";

type ExchangeOrder = {
  status: string;
  damagePenaltyRentId?: string;
  payment?: {status?: string; paidAt?: string | Date} | null;
  items: {quantity: number}[];
  exchanges?: PurchaseExchange[];
};

export function countPickedUnits(order: ExchangeOrder, index: number) {
  return order.exchanges?.reduce((count, entry) => count +
    (entry.itemIndex === index ? (entry.damagedQuantity ?? 0) + (entry.status !== "declined" ? entry.replacement.quantity : 0) : 0), 0) ?? 0;
}

export function canExchangeUnit(order: ExchangeOrder, index: number) {
  const item = order.items[index];
  return !!item && !order.damagePenaltyRentId && (order.status === "cancelled" || order.status === "received") &&
    (order.payment?.status === "paid" || !!order.payment?.paidAt) &&
    countPickedUnits(order, index) < item.quantity;
}

export function exchangePath(orderId: string, index?: number) {
  const path = `/dashboard/orders/${encodeURIComponent(orderId)}/exchange`;
  return index === undefined ? path : `${path}/${index}`;
}

export type ExchangePick = {
  itemIndex: number;
  outfitId: string;
  variantId: string;
  size: string;
  quantity: number;
  name: string;
  color: string;
  price: number;
  imageURL?: string;
};

type ExchangeDraft = {
  orderId: string;
  order: IOrder;
  quantities: Record<number, number>;
  picks: ExchangePick[];
  setQuantity: (index: number, quantity: number) => void;
  addPick: (pick: ExchangePick) => void;
  removePick: (pick: ExchangePick) => void;
};

export const ExchangeDraftContext = createContext<ExchangeDraft | null>(null);
export const useExchangeDraft = () => useContext(ExchangeDraftContext);

export type ExchangePicker = {
  orderId: string;
  itemIndex: number;
  originalPrice: number;
  category: string;
  originalId: string;
  picked: number;
  quantity: number;
  pendingReplacements: Pick<ExchangePick, "outfitId" | "variantId" | "size" | "quantity">[];
  addPick: (pick: ExchangePick) => void;
};
export const ExchangeContext = createContext<ExchangePicker | null>(null);
export const useExchangePicker = () => useContext(ExchangeContext);
export function exchangeDifferenceCents(replacementPrice: number, originalPrice: number, quantity: number) {
  return Math.max(0, Math.round(replacementPrice * 100) - Math.round(originalPrice * 100)) * quantity;
}

export function matchesExchange(outfit: IOutfit, exchange: ExchangePicker) {
  return !!outfit._id && outfit._id.toLowerCase() !== exchange.originalId.toLowerCase() &&
    !!exchange.category.trim() && outfit.category.trim().toLowerCase() === exchange.category.trim().toLowerCase() &&
    outfit.price != null && String(outfit.price).trim() !== "" && Number.isFinite(Number(outfit.price)) && Number(outfit.price) >= 0 &&
    outfit.variants.some(variant => variant.sizes.some(size => size.stock > 0));
}

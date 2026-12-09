"use client";
import {createContext, useContext} from "react";
import type {IOutfit} from "@/features/admin-dashboard/inventory-tab/types/IOutfit";
import type {PurchaseExchange} from "./components/PurchaseExchanges";

type ExchangeOrder = {
  status: string;
  payment?: {status?: string; paidAt?: string | Date} | null;
  items: {quantity: number}[];
  exchanges?: PurchaseExchange[];
};

export function countPickedUnits(order: ExchangeOrder, index: number) {
  return order.exchanges?.filter(entry => entry.itemIndex === index && entry.status !== "declined").length ?? 0;
}

export function canExchangeUnit(order: ExchangeOrder, index: number) {
  const item = order.items[index];
  return !!item && order.status !== "exchanged" &&
    order.payment?.status !== "refunded" && (order.payment?.status === "paid" || !!order.payment?.paidAt) &&
    countPickedUnits(order, index) < item.quantity;
}

export function exchangePath(orderId: string, index: number) {
  return `/dashboard/orders/${encodeURIComponent(orderId)}/exchange/${index}`;
}

export type ExchangePicker = {orderId: string; itemIndex: number; originalPrice: number; category: string; originalId: string; picked: number; quantity: number};
export const ExchangeContext = createContext<ExchangePicker | null>(null);
export const useExchangePicker = () => useContext(ExchangeContext);
export function matchesExchange(outfit: IOutfit, exchange: ExchangePicker) {
  return outfit._id !== exchange.originalId && !!exchange.category.trim() && outfit.category.trim().toLowerCase() === exchange.category.trim().toLowerCase() &&
    outfit.price != null && String(outfit.price).trim() !== "" && Number.isFinite(Number(outfit.price)) &&
    outfit.variants.some(variant => variant.sizes.some(size => size.stock > 0));
}

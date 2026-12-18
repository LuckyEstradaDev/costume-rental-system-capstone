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

export function availableExchangeCopies(order: ExchangeOrder, index: number) {
  const requested = new Set(order.exchanges?.filter((entry) => entry.itemIndex === index)
    .flatMap((entry) => entry.originalUnits ?? []));
  return Array.from({length: order.items[index]?.quantity ?? 0}, (_, unit) => unit + 1)
    .filter((unit) => !requested.has(unit));
}

export function canExchangeUnit(order: ExchangeOrder, index: number) {
  return !order.damagePenaltyRentId && (order.status === "cancelled" || order.status === "received") &&
    (order.payment?.status === "paid" || !!order.payment?.paidAt) &&
    availableExchangeCopies(order, index).length > 0;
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

type ExchangeCopy = {itemIndex: number; copy: number};
export type ExchangeDraftPick = ExchangePick & ExchangeCopy;

type ExchangeDraft = {
  orderId: string;
  order: IOrder;
  activeCopy: ExchangeCopy | null;
  picks: ExchangeDraftPick[];
  selectCopy: (copy: ExchangeCopy) => void;
  addPick: (pick: ExchangePick) => void;
  removePick: (pick: ExchangeDraftPick) => void;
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

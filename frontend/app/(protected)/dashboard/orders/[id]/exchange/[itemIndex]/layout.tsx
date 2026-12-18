"use client";

import {BackLink} from "@/components/ui/back-navigation";
import {useParams} from "next/navigation";

import {availableExchangeCopies, canExchangeUnit, ExchangeContext, exchangePath, useExchangeDraft} from "@/features/user-dashboard/orders/exchangePicker";

export default function ExchangeItemLayout({children}: {children: React.ReactNode}) {
  const {itemIndex} = useParams<{itemIndex: string}>();
  const draft = useExchangeDraft();
  if (!draft) return null;

  const {order, orderId, activeCopy, picks, addPick} = draft;
  const index = Number(itemIndex);
  const item = order.items[index];
  const backLink = (
    <BackLink href={exchangePath(orderId)}>Back to exchange selection</BackLink>
  );
  if (!/^\d+$/.test(itemIndex) || !item || !canExchangeUnit(order, index) || activeCopy?.itemIndex !== index ||
      !availableExchangeCopies(order, index).includes(activeCopy.copy) ||
      picks.some((pick) => pick.itemIndex === index && pick.copy === activeCopy.copy)) {
    return backLink;
  }

  const pendingReplacements = order.exchanges?.filter(({status, inspectionId}) => status === "requested" && !inspectionId)
    .map(({replacement}) => replacement) ?? [];

  return (
    <ExchangeContext.Provider value={{
      orderId, itemIndex: index, originalPrice: item.price, category: item.category,
      originalId: item.outfitId, picked: 0, quantity: 1, pendingReplacements: [...pendingReplacements, ...picks], addPick,
    }}>
      <div className="mb-4">
        {backLink}
      </div>
      {children}
    </ExchangeContext.Provider>
  );
}

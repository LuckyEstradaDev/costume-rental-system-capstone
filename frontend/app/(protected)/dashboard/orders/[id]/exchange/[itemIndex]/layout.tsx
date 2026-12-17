"use client";

import {useParams} from "next/navigation";
import {ChevronLeft} from "lucide-react";
import {canExchangeUnit, ExchangeContext, exchangePath, useExchangeDraft} from "@/features/user-dashboard/orders/exchangePicker";
import Link from "next/link";

export default function ExchangeItemLayout({children}: {children: React.ReactNode}) {
  const {itemIndex} = useParams<{itemIndex: string}>();
  const draft = useExchangeDraft();
  if (!draft) return null;

  const {order, orderId, quantities, picks, addPick} = draft;
  const index = Number(itemIndex);
  const item = order.items[index];
  const quantity = quantities[index] ?? 0;
  const picked = picks.filter((pick) => pick.itemIndex === index).reduce((sum, pick) => sum + pick.quantity, 0);
  const backLink = (
    <Link href={exchangePath(orderId)}
      className="inline-flex min-h-9 items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
      <ChevronLeft className="size-4" aria-hidden /> Back to exchange selection
    </Link>
  );
  if (!/^\d+$/.test(itemIndex) || !item || !canExchangeUnit(order, index) || picked >= quantity) {
    return backLink;
  }

  const pendingReplacements = order.exchanges?.filter(({status}) => status === "requested")
    .map(({replacement}) => replacement) ?? [];

  return (
    <ExchangeContext.Provider value={{
      orderId, itemIndex: index, originalPrice: item.price, category: item.category,
      originalId: item.outfitId, picked, quantity, pendingReplacements: [...pendingReplacements, ...picks], addPick,
    }}>
      <div className="mb-4">
        {backLink}
      </div>
      {children}
    </ExchangeContext.Provider>
  );
}

"use client";

import {useParams} from "next/navigation";
import {canExchangeUnit, ExchangeContext, exchangePath, useExchangeDraft} from "@/features/user-dashboard/orders/exchangePicker";
import {Button} from "@/components/ui/button";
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
  if (!/^\d+$/.test(itemIndex) || !item || !canExchangeUnit(order, index) || picked >= quantity) {
    return <Button asChild variant="outline"><Link href={exchangePath(orderId)}>Back to exchange selection</Link></Button>;
  }

  const pendingReplacements = order.exchanges?.filter(({status}) => status === "requested")
    .map(({replacement}) => replacement) ?? [];

  return (
    <ExchangeContext.Provider value={{
      orderId, itemIndex: index, originalPrice: item.price, category: item.category,
      originalId: item.outfitId, picked, quantity, pendingReplacements: [...pendingReplacements, ...picks], addPick,
    }}>
      <section className="mb-6 space-y-2">
        <Link href={exchangePath(orderId)} className="text-sm text-muted-foreground hover:text-primary">
          Back to exchange selection
        </Link>
        <p className="text-lg font-semibold text-primary">Choose replacements for {item.name}</p>
        <p className="text-base text-foreground">Replacements selected for {picked} of {quantity} outfits.</p>
      </section>
      {children}
    </ExchangeContext.Provider>
  );
}

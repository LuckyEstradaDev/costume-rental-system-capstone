"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {ChevronLeft} from "lucide-react";
import {motion} from "framer-motion";
import {fadeIn, staggerContainer, staggerItem} from "@/components/motion";
import {Button} from "@/components/ui/button";
import {useNotification} from "@/components/ui/alert";
import {api} from "@/lib/axios";
import {formatCurrency} from "@/lib/formatters";
import {formatSizeLabel} from "@/lib/size";
import {CartRemoveButton} from "@/features/user-dashboard/cart/components/CartRemoveButton";
import {OrderImage} from "@/features/user-dashboard/orders/components/OrderImage";
import {OrderGarmentCardContent} from "@/features/user-dashboard/orders/components/OrderGarmentCardContent";
import {
  availableExchangeCopies, canExchangeUnit, exchangeDifferenceCents, exchangePath, useExchangeDraft, type ExchangeDraftPick,
} from "@/features/user-dashboard/orders/exchangePicker";

export default function ExchangeSelectionPage() {
  const draft = useExchangeDraft();
  const router = useRouter();
  const client = useQueryClient();
  const {notify} = useNotification();
  const submit = useMutation({
    mutationFn: async ({orderId, selections, picks}: {
      orderId: string;
      selections: {itemIndex: number; quantity: number}[];
      picks: ExchangeDraftPick[];
    }) => {
      const replacements = picks.map(({itemIndex, outfitId, variantId, size, quantity, copy}) =>
        ({itemIndex, outfitId, variantId, size, quantity, unit: copy}));
      await api.post(`/api/users/orders/details/${encodeURIComponent(orderId)}/exchanges`, {selections, replacements});
    },
    onSuccess: (_, {orderId}) => {
      void client.invalidateQueries({queryKey: ["user-order", orderId]});
      void client.invalidateQueries({queryKey: ["exchange-order"], refetchType: "none"});
      notify({title: "Exchange requested", description: "Staff will review your replacements.", variant: "success"});
      router.replace(`/dashboard/orders/${encodeURIComponent(orderId)}`);
    },
    onError: (error) => {
      notify({
        title: "Exchange request failed",
        description: isAxiosError(error) ? error.response?.data?.message ?? "Try again." : "Try again.",
        variant: "error",
      });
    },
  });

  if (!draft) return null;
  const {orderId, order, picks, selectCopy, removePick} = draft;
  const choices = order.items.flatMap((item, itemIndex) =>
    canExchangeUnit(order, itemIndex)
      ? [{item, itemIndex}]
      : [],
  );
  const copies = choices.flatMap(({item, itemIndex}) =>
    availableExchangeCopies(order, itemIndex).map((copy) => ({item, itemIndex, copy})),
  );
  const selections = choices.flatMap(({itemIndex}) => {
    const quantity = picks.filter((pick) => pick.itemIndex === itemIndex).length;
    return quantity > 0 ? [{itemIndex, quantity}] : [];
  });
  const canSubmit = picks.length > 0 && picks.every((pick) =>
    copies.some(({itemIndex, copy}) => itemIndex === pick.itemIndex && copy === pick.copy),
  );
  const replacementTotalCents = picks.reduce((total, pick) => total + Math.round(pick.price * 100) * pick.quantity, 0);
  const amountDueCents = picks.reduce((total, pick) => {
    const originalPrice = order.items[pick.itemIndex]?.price ?? pick.price;
    return total + exchangeDifferenceCents(pick.price, originalPrice, pick.quantity);
  }, 0);

  return (
    <section className="space-y-5 pb-[calc(5rem+env(safe-area-inset-bottom))]">
      <Link
        href={`/dashboard/orders/${encodeURIComponent(orderId)}`}
        className="inline-flex cursor-pointer items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden /> Back to order
      </Link>
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-primary">Choose outfits to exchange</h1>
        <p className="text-muted-foreground">Choose a garment and its replacement. Then send your request or add another garment.</p>
      </div>
      <motion.div
        variants={staggerContainer}
        initial="hidden"
        animate="visible"
        className="grid grid-cols-2 items-start gap-3 sm:grid-cols-3"
      >
        {copies.map(({item, itemIndex, copy}) => {
          const picked = picks.some((pick) => pick.itemIndex === itemIndex && pick.copy === copy);
          return (
            <motion.div key={`${itemIndex}:${copy}`} variants={staggerItem} className="min-w-0 space-y-3">
              <Button type="button" variant="outline"
                disabled={submit.isPending || picked}
                onClick={() => {
                  selectCopy({itemIndex, copy});
                  router.push(exchangePath(orderId, itemIndex));
                }}
                className={`h-auto w-full flex-col items-stretch justify-start gap-0 overflow-hidden whitespace-normal p-0 text-left ${picked ? "border-primary" : ""}`}>
                <OrderGarmentCardContent item={item} unit={item.quantity > 1 ? copy : undefined} />
                {picked && <span className="px-3 pb-3 text-sm font-medium sm:px-4">Replacement selected</span>}
              </Button>
            </motion.div>
          );
        })}
      </motion.div>
      {picks.length > 0 && (
        <motion.section variants={fadeIn} initial="hidden" animate="visible" className="min-w-0 space-y-4">
          <h2 className="text-xl font-semibold text-primary md:text-2xl">Your selections</h2>
          <div className="overflow-x-auto" role="region" aria-label="Selected replacements" tabIndex={0}>
            <table className="w-full whitespace-nowrap text-left">
              <thead className="text-sm text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-medium">Original garment</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Replacement</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Qty × price</th>
                  <th scope="col" className="py-2 pl-4 text-right font-medium">Total</th>
                  <th scope="col" className="w-12 pl-3"><span className="sr-only">Remove</span></th>
                </tr>
              </thead>
              <tbody>
                {picks.map((pick) => {
                  const original = order.items[pick.itemIndex];
                  const unitPrice = pick.price;
                  const variant = [formatSizeLabel(pick.size), pick.color].filter(Boolean).join(" · ");
                  return (
                    <tr key={`${pick.itemIndex}:${pick.copy}`}>
                      <td className="py-2 pr-4">
                        <div className="font-medium">{original?.name ?? "Original garment"}</div>
                        {original && <div className="text-sm text-muted-foreground">
                          {[formatSizeLabel(original.size), original.color, original.quantity > 1 ? `Item #${pick.copy}` : ""]
                            .filter(Boolean).join(" · ")}
                        </div>}
                      </td>
                      <td className="py-2 pr-4">
                        <div className="flex items-center gap-3">
                          <span className="relative size-12 shrink-0 overflow-hidden rounded-md bg-muted ring-1 ring-border/50">
                            <OrderImage src={pick.imageURL} alt="" fill sizes="48px" className="object-cover" />
                          </span>
                          <span className="font-medium">{pick.name}</span>
                          <span className="text-sm text-muted-foreground">{variant}</span>
                        </div>
                      </td>
                      <td className="px-4 py-2 text-right text-sm tabular-nums">
                        {pick.quantity} × {formatCurrency(unitPrice)}
                      </td>
                      <td className="py-2 pl-4 text-right font-semibold tabular-nums">
                        {formatCurrency(unitPrice * pick.quantity)}
                      </td>
                      <td className="py-2 pl-3 text-right">
                        <CartRemoveButton aria-label={`Remove ${pick.name}, ${variant}`} disabled={submit.isPending}
                          onClick={() => removePick(pick)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <dl className="space-y-2 border-t border-border/50 pt-4 text-sm text-primary [&>div]:flex [&>div]:justify-between [&>div]:gap-4">
            <div><dt>Replacement value</dt><dd>{formatCurrency(replacementTotalCents / 100)}</dd></div>
            <div><dt>Original purchase credit</dt><dd>−{formatCurrency((replacementTotalCents - amountDueCents) / 100)}</dd></div>
            <div className="font-semibold"><dt>Due at handover</dt><dd>{formatCurrency(amountDueCents / 100)}</dd></div>
          </dl>
        </motion.section>
      )}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border/50 bg-background pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex w-full max-w-7xl justify-end px-4 py-3 md:px-8">
          <Button type="button" size="lg" className="w-full sm:w-auto" loading={submit.isPending} disabled={!canSubmit}
            onClick={() => submit.mutate({orderId, selections, picks})}>
            Send exchange request
          </Button>
        </div>
      </div>
    </section>
  );
}

"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {QuantityStepper} from "@/components/ui/quantity-stepper";
import {useNotification} from "@/components/ui/alert";
import {api} from "@/lib/axios";
import {
  canExchangeUnit, countPickedUnits, exchangePath, useExchangeDraft, type ExchangePick,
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
      picks: ExchangePick[];
    }) => {
      const replacements = picks.map(({itemIndex, outfitId, variantId, size, quantity}) =>
        ({itemIndex, outfitId, variantId, size, quantity}));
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
  const {orderId, order, quantities, picks, setQuantity, removePick} = draft;
  const choices = order.items.flatMap((item, itemIndex) =>
    canExchangeUnit(order, itemIndex)
      ? [{item, itemIndex, available: item.quantity - countPickedUnits(order, itemIndex)}]
      : [],
  );
  const selections = choices.filter(({itemIndex}) => quantities[itemIndex] > 0)
    .map(({itemIndex}) => ({itemIndex, quantity: quantities[itemIndex]}));
  const canSubmit = selections.length > 0 &&
    selections.every(({itemIndex, quantity}) => {
      const available = choices.find((choice) => choice.itemIndex === itemIndex)?.available ?? 0;
      return quantity <= available &&
        picks.filter((pick) => pick.itemIndex === itemIndex).reduce((sum, pick) => sum + pick.quantity, 0) === quantity;
    }) && picks.every((pick) => selections.some(({itemIndex}) => itemIndex === pick.itemIndex));

  return (
    <section className="space-y-5">
      <Link href={`/dashboard/orders/${encodeURIComponent(orderId)}`} className="text-sm text-muted-foreground hover:text-primary">
        Back to order
      </Link>
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-primary">Choose outfits to exchange</h1>
        <p className="text-muted-foreground">Pick a replacement for every selected unit before sending your request.</p>
      </div>
      {choices.map(({item, itemIndex, available}) => {
        const quantity = quantities[itemIndex] ?? 0;
        const itemPicks = picks.filter((pick) => pick.itemIndex === itemIndex);
        const picked = itemPicks.reduce((sum, pick) => sum + pick.quantity, 0);
        return (
          <div key={itemIndex} className="space-y-3 rounded-lg border p-4">
            <label className="flex items-center gap-3">
              <Checkbox checked={quantity > 0} disabled={submit.isPending}
                onCheckedChange={(checked) => setQuantity(itemIndex, checked === true ? 1 : 0)} />
              <span>{item.name} · {item.color} · {item.size}</span>
            </label>
            {quantity > 0 && (
              <div className="space-y-3">
                <QuantityStepper value={quantity} max={available} disabled={submit.isPending}
                  onChange={(next) => setQuantity(itemIndex, next)} />
                <p className="text-sm text-muted-foreground">{picked} of {quantity} replacements selected</p>
                {itemPicks.map((pick) => (
                  <div key={JSON.stringify([pick.outfitId, pick.variantId, pick.size])} className="flex flex-wrap items-center gap-2">
                    <span>{pick.quantity} × {pick.name} · {pick.color} · {pick.size}</span>
                    <Button type="button" variant="ghost" size="sm" disabled={submit.isPending} onClick={() => removePick(pick)}>
                      Remove
                    </Button>
                  </div>
                ))}
                {picked < quantity && !submit.isPending && (
                  <Button asChild variant="outline"><Link href={exchangePath(orderId, itemIndex)}>Choose replacement</Link></Button>
                )}
              </div>
            )}
          </div>
        );
      })}
      <Button type="button" loading={submit.isPending} disabled={!canSubmit}
        onClick={() => submit.mutate({orderId, selections, picks})}>
        Send exchange request
      </Button>
    </section>
  );
}

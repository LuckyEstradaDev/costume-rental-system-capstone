"use client";

import {isAxiosError} from "axios";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {BackLink} from "@/components/ui/back-navigation";
import {Button} from "@/components/ui/button";
import {api} from "@/lib/axios";
import {formatCurrency} from "@/lib/formatters";

type PaymentStatus = {amount: number; status: string; available: boolean; started: boolean; livemode: boolean};
type Checkout = {status: "open"; url: string} | {status: "paid"};

export function QuickPayCheckout({reference}: {reference: string}) {
  const client = useQueryClient();
  const queryKey = ["quickpay-order", reference];
  const orderPath = `/dashboard/orders/${encodeURIComponent(reference)}`;
  const endpoint = `/api/quickpay/orders/${encodeURIComponent(reference)}`;
  const status = useQuery({
    queryKey, enabled: Boolean(reference),
    queryFn: async () => (await api.get<PaymentStatus>(endpoint)).data,
    refetchInterval: (query) => query.state.data?.status === "pending" && query.state.data.started ? 3000 : false,
  });
  const checkout = useMutation({
    mutationFn: async () => (await api.post<Checkout>(endpoint)).data,
    onSuccess: (result) => {
      if (result.status === "open") window.location.assign(result.url);
      else void client.invalidateQueries({queryKey});
    },
  });
  const error = checkout.error ?? status.error;
  const payment = status.data;

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <BackLink href={reference ? orderPath : "/dashboard/orders"}>Back to order</BackLink>
      <section className="space-y-4 rounded-lg border bg-card p-6">
        <h1 className="text-2xl font-semibold">QuickPay checkout</h1>
        {reference && <p className="text-sm text-muted-foreground">{reference}</p>}
        {status.isLoading && <p role="status">Loading payment…</p>}
        {!reference && <p>Open QuickPay from an order to continue.</p>}
        {payment?.status === "paid" && <p role="status">{payment.livemode ? "Payment confirmed." : "Test payment confirmed."}</p>}
        {payment?.status !== "paid" && payment?.available && (
          <>
            <p>Full QuickPay payment: <strong>{formatCurrency(payment.amount / 100)}</strong></p>
            {!payment.livemode && <p className="text-sm text-muted-foreground">Test mode. No money is charged.</p>}
            {payment.started && <p className="text-sm text-muted-foreground" role="status">Checking for payment confirmation.</p>}
            <Button onClick={() => checkout.mutate()} disabled={checkout.isPending}>
              {checkout.isPending ? "Opening QuickPay…" : payment.started ? "Resume QuickPay" : "Continue to QuickPay"}
            </Button>
          </>
        )}
        {payment && payment.status !== "paid" && !payment.available && <p>QuickPay is unavailable for this order.</p>}
        {error && <p role="alert" className="text-sm text-destructive">
          {isAxiosError<{message?: string}>(error) ? error.response?.data?.message ?? "QuickPay is unavailable." : "QuickPay is unavailable."}
        </p>}
      </section>
    </div>
  );
}

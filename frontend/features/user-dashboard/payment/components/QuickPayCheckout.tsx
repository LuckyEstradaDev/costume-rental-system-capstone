"use client";

import {isAxiosError} from "axios";
import {useEffect, useState} from "react";
import Image from "next/image";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {BackLink} from "@/components/ui/back-navigation";
import {Button} from "@/components/ui/button";
import {api} from "@/lib/axios";
import {formatCurrency} from "@/lib/formatters";

type PaymentStatus = {amount: number; status: string; available: boolean; started: boolean; livemode: boolean};
type Checkout = {
  status: "open"; amount: number; checkoutId: string; qrImage: string | null; expiresAt: string | null;
} | {status: "paid"};

export function QuickPayCheckout({reference}: {reference: string}) {
  const client = useQueryClient();
  const [expiredCheckoutId, setExpiredCheckoutId] = useState<string>();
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
    onSuccess: () => {
      setExpiredCheckoutId(undefined);
      void client.invalidateQueries({queryKey});
    },
  });
  const activeCheckout = checkout.data?.status === "open" ? checkout.data : null;
  const checkoutId = activeCheckout?.checkoutId;
  const expiresAt = activeCheckout?.expiresAt;
  useEffect(() => {
    if (!checkoutId || !expiresAt) return;
    const timeRemaining = Date.parse(expiresAt) - Date.now();
    if (!Number.isFinite(timeRemaining)) return;
    const timer = window.setTimeout(() => setExpiredCheckoutId(checkoutId), Math.max(0, timeRemaining));
    return () => window.clearTimeout(timer);
  }, [checkoutId, expiresAt]);
  const expired = Boolean(checkoutId && expiredCheckoutId === checkoutId);
  const error = checkout.error ?? status.error;
  const payment = status.data;

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <BackLink href={reference ? orderPath : "/dashboard/orders"}>Back to order</BackLink>
      <section className="space-y-4 rounded-lg border bg-card p-6">
        <h1 className="text-2xl font-semibold">Pay with QR Ph</h1>
        {reference && <p className="text-sm text-muted-foreground">{reference}</p>}
        {status.isLoading && <p role="status">Loading payment…</p>}
        {!reference && <p>Open QuickPay from an order to continue.</p>}
        {payment?.status === "paid" && <p role="status">{payment.livemode ? "Payment confirmed." : "Test payment confirmed."}</p>}
        {payment?.status !== "paid" && payment?.available && (
          <>
            <p>Full QuickPay payment: <strong>{formatCurrency((activeCheckout?.amount ?? payment.amount) / 100)}</strong></p>
            {!payment.livemode && <p className="text-sm text-muted-foreground">Test mode. No money is charged.</p>}
            {activeCheckout && !expired ? (
              <div className="space-y-3">
                {activeCheckout.qrImage && (
                  <>
                    <Image
                      src={activeCheckout.qrImage}
                      alt="QR Ph code for this payment"
                      width={256}
                      height={256}
                      unoptimized
                      referrerPolicy="no-referrer"
                      className="h-auto w-64 max-w-full rounded-md bg-white"
                    />
                    {payment.livemode && (
                      <p className="text-sm text-muted-foreground">Scan with GCash, Maya, or a participating bank app.</p>
                    )}
                  </>
                )}
                {!payment.livemode && (
                  <p className="break-all text-sm text-muted-foreground">Test checkout ID: {activeCheckout.checkoutId}</p>
                )}
                <p className="text-sm text-muted-foreground" role="status">Waiting for payment confirmation.</p>
              </div>
            ) : (
              <>
                {expired && <p role="status" className="text-sm text-muted-foreground">This QR Ph code expired.</p>}
                <Button onClick={() => checkout.mutate()} disabled={checkout.isPending}>
                  {checkout.isPending ? "Loading QR Ph code…" : expired ? "Get a new QR Ph code" : "Show QR Ph code"}
                </Button>
              </>
            )}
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

export function usesQuickPayForPurchase(hasReservation: boolean) {
  return process.env.NEXT_PUBLIC_QUICKPAY_ENABLED === "true" &&
    !hasReservation;
}

export function paymentPath(reference: string, useQuickPay: boolean) {
  const page = useQuickPay ? "quickpay" : "status";
  return `/dashboard/payment/${page}?order_id=${encodeURIComponent(reference)}`;
}

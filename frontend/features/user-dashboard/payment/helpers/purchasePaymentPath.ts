export function usesQuickPayForPurchase(amount: number, hasReservation: boolean) {
  return process.env.NEXT_PUBLIC_QUICKPAY_ENABLED === "true" &&
    !hasReservation && Number.isInteger(amount) && amount >= 100 && amount <= 50000;
}

export function paymentPath(reference: string, useQuickPay: boolean) {
  const page = useQuickPay ? "quickpay" : "status";
  return `/dashboard/payment/${page}?order_id=${encodeURIComponent(reference)}`;
}

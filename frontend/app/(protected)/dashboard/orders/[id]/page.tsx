"use client";

import Link from "next/link";
import {useParams, useRouter} from "next/navigation";
import {motion} from "framer-motion";
import {isAxiosError} from "axios";
import {ArrowLeft, ChevronLeft, CreditCard, SearchX, XCircle} from "lucide-react";
import {fadeInUp} from "@/components/motion";
import {Button} from "@/components/ui/button";
import {Skeleton} from "@/components/ui/skeleton";
import {cn} from "@/lib/utils";
import {CancellationPolicy} from "@/features/user-dashboard/cart/components/CancellationPolicy";
import {OrderDetails} from "@/features/user-dashboard/orders/components/OrderDetails";
import {canExchangeUnit, exchangePath} from "@/features/user-dashboard/orders/exchangePicker";
import {
  cancelOrderService,
  fetchOrderByIdService,
  requestOrderRefundService,
} from "@/features/user-dashboard/orders/services/orderService";
import {useAuth} from "@/features/auth/hooks/useAuth";
import {useReview} from "@/features/user-dashboard/review/hooks/useReview";
import {AlertDialogComponent} from "@/components/AlertDialog";
import {
  calculateReservationAmount,
  formatCurrency,
  getRemainingBalance,
} from "@/lib/formatters";
import {isOrderReference, normalizeReference} from "@/lib/reference-path";
import {EmptyState} from "@/components/ui/empty-state";
import type {UserOrderDetails} from "@/features/user-dashboard/orders/services/orderService";
import {serverErrorMessage} from "@/features/auth/services/authService";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {ONLINE_PAYMENT_METHODS} from "@/features/user-dashboard/payment/types/IPaymongo";
import {usePackages} from "@/features/admin-dashboard/packages/hooks/usePackages";
import {Alert, useNotification} from "@/components/ui/alert";

const PAYABLE_METHODS = [...ONLINE_PAYMENT_METHODS, "online"];
const orderCanvas = "min-w-0 space-y-6";

export default function OrderDetailsPage() {
  const router = useRouter();
  const params = useParams<{id: string}>();
  const orderId = normalizeReference(params.id);
  const isValidOrderReference = isOrderReference(orderId);
  const {user} = useAuth();
  const {userReviews} = useReview();
  const queryClient = useQueryClient();
  const {notify} = useNotification();

  const {
    data: order = null,
    error,
    isLoading,
    isError,
    fetchStatus,
    isFetchedAfterMount,
  } = useQuery<UserOrderDetails>({
    queryKey: ["user-order", orderId],
    queryFn: () => fetchOrderByIdService(orderId),
    enabled: isValidOrderReference,
    refetchOnMount: "always",
  });

  const cancelOrderMutation = useMutation({
    mutationFn: cancelOrderService,
    onSuccess: () => {
      queryClient.invalidateQueries({queryKey: ["user-order", orderId]});
      notify({
        title: "Order cancelled",
        description: "Your order has been successfully cancelled.",
        variant: "success",
      });
    },
  });

  const refundRequest = useMutation({
    mutationFn: requestOrderRefundService,
    onSuccess: ({refundRequested, ...refund}, reference) => {
      queryClient.setQueryData<UserOrderDetails>(["user-order", reference], (order) =>
        order ? {...order, refundRequested, refund} : order,
      );
      notify({
        title: "Refund requested",
        description: "Your request was sent to admins and staff.",
        variant: "success",
      });
    },
    onError: (error, reference) => {
      void queryClient.invalidateQueries({queryKey: ["user-order", reference]});
      notify({
        title: "Unable to request a refund",
        description: serverErrorMessage(error),
        variant: "error",
      });
    },
  });

  const handleCancelOrder = async () => {
    if (!order) return;

    try {
      await cancelOrderMutation.mutateAsync({orderId, status: "cancelled"});
    } catch {
      notify({
        title: "Server Error",
        description: "There was an error in the server",
        variant: "error",
      });
    }
  };

  const reservation = order?.payment?.reservation;
  const isReservation = Boolean(reservation?.requested);
  const reservationPaid = reservation?.status === "paid";
  const reservationAmount = Number(
    reservation?.amount ?? calculateReservationAmount(order?.totalAmount ?? 0),
  );
  const finalPaymentMethod = order?.payment?.method;
  const reservationMethod = reservation?.method ?? finalPaymentMethod;
  const remainingBalance = getRemainingBalance(
    order?.totalAmount ?? 0,
    reservationAmount,
  );

  const needsReservationPayment =
    isReservation &&
    !reservationPaid &&
    reservation?.status !== "expired" &&
    reservation?.status !== "forfeited" &&
    order?.status !== "cancelled" &&
    PAYABLE_METHODS.includes(reservationMethod ?? "");

  const needsFinalOnlinePayment =
    isReservation &&
    reservationPaid &&
    order?.payment?.status === "pending" &&
    order.status !== "cancelled" &&
    PAYABLE_METHODS.includes(finalPaymentMethod ?? "");

  const needsOnlinePayment =
    !isReservation &&
    order?.payment?.status === "pending" &&
    order.status !== "cancelled" &&
    PAYABLE_METHODS.includes(finalPaymentMethod ?? "");
  const canPayNow = needsReservationPayment || needsFinalOnlinePayment || needsOnlinePayment;

  const cancellableStatuses =
    order?.type === "rent"
      ? ["pending", "reserved", "ready", "active", "overdue"]
      : ["pending", "reserved", "ready"];
  const canCancel = Boolean(
    order && cancellableStatuses.includes(order.status),
  );

  const refund = fetchStatus === "idle" && isFetchedAfterMount && !isError
    ? order?.refund
    : undefined;
  const canRequestRefund = refund?.eligibility === "eligible" && refund.amount > 0;
  const refundOutcome =
    refund?.eligibility === "refunded"
      ? "Payment refunded"
      : refund?.eligibility === "requested"
        ? "Refund requested"
        : undefined;
  const fullyPaid = order?.payment?.status === "paid" || Boolean(order?.payment?.paidAt);
  const showRefundAction = order?.status === "cancelled" && !fullyPaid && !refundOutcome;
  const exchangeItemIndex = order?.type === "purchase"
    ? order.items.findIndex((_, index) => canExchangeUnit(order, index))
    : -1;
  const showExchangeAction = exchangeItemIndex >= 0;
  const showActionBar = canPayNow || canCancel || showRefundAction || showExchangeAction;
  const refundWindowExpired = refund?.eligibility === "reservation-window-expired";
  const paidReservationOnly =
    order?.payment?.status !== "paid" &&
    (reservationPaid || reservation?.status === "forfeited");
  const refundStatusMessage = (() => {
    if (fullyPaid) return "Fully paid outfits are non-refundable for a change of mind. A cancelled, fully paid purchase qualifies for an exchange for a different outfit from the same category at any price.";
    if (refund?.eligibility === "no-refundable-payment") {
      return paidReservationOnly
        ? "The reservation fee can be refunded during the first five days after payment."
        : "This order has no refundable payment.";
    }
    if (canRequestRefund) return undefined;
    return fetchStatus === "fetching"
      ? "Checking refund eligibility…"
      : "Refund eligibility could not be verified.";
  })();

  // The package a package order belongs to is resolved from the package list.
  const {data: packages = []} = usePackages();

  const backToOrdersAction = (
    <Button asChild variant="outline">
      <Link href="/dashboard/orders">
        <ArrowLeft className="size-4" aria-hidden />
        Back to orders
      </Link>
    </Button>
  );

  if (!isValidOrderReference) {
    return (
      <div>
        {backToOrdersAction}
        <EmptyState icon={SearchX} title="Order not found" />
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className={orderCanvas}>
        <BackToOrdersButton />
        <LoadingSkeleton />
      </div>
    );
  }

  if (!order) {
    return (
      <div>
        {backToOrdersAction}
        <EmptyState icon={SearchX} title={isError && (!isAxiosError(error) || error.response?.status !== 404) ? "Unable to load order" : "Order not found"} />
      </div>
    );
  }

  return (
    <div className={cn(orderCanvas, showActionBar && "pb-[calc(6rem+env(safe-area-inset-bottom))]")}>
      <BackToOrdersButton />

      <div>
        <motion.div
          variants={fadeInUp}
          initial="hidden"
          animate="visible"
          className="rounded-lg bg-primary px-5 py-6 text-primary-foreground md:px-6"
        >
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="break-all text-2xl font-semibold sm:text-3xl">
                {order.referenceID}
              </h1>
            </div>
          </div>
        </motion.div>
      </div>
      {order.status === "cancelled" && refundOutcome !== "Payment refunded" && (
        refundOutcome ? (
          <Alert title={refundOutcome} variant="success" />
        ) : refundWindowExpired ? (
          <div id="refund-availability" role="status">
            <CancellationPolicy reservationOnly />
          </div>
        ) : refundStatusMessage && (
          <Alert id="refund-availability" title={refundStatusMessage} variant="info" />
        )
      )}
      {order.status === "overdue" && (
        <section className="min-w-0 rounded-lg border border-border/50 bg-background p-5 md:p-6">
          <p className="text-base text-destructive leading-relaxed">
            This rent is overdue. Please return the outfit as soon as possible
            and settle your late return fee of{" "}
            {formatCurrency(order.totalAmount)}.
          </p>
        </section>
      )}
      {reservation?.method === "cash" &&
        (reservation.status === "pending" ||
          reservation.status === "approved" ||
          reservationPaid) &&
        order.payment?.status === "pending" &&
        order.status !== "cancelled" && (
          <p className="rounded-lg border border-border/50 bg-background p-5 text-base leading-relaxed text-foreground md:p-6">
            {reservation.status === "pending"
              ? `Pay the ${formatCurrency(reservationAmount)} reservation fee in cash within 24 hours of placing your order. The remaining ${formatCurrency(remainingBalance)} is due at pickup.`
              : reservationPaid
                ? `Your cash reservation fee is paid. Pay the remaining ${formatCurrency(remainingBalance)} in cash at pickup.`
                : "Your cash reservation is approved and the outfit is held. Pay the full amount within 24 hours of placing your order to avoid automatic cancellation."}
          </p>
        )}
      {canPayNow && (
        <section className="min-w-0 rounded-lg bg-emerald-50 p-4 text-emerald-950 sm:p-5 dark:bg-emerald-950 dark:text-emerald-100">
          <h2 className="text-lg font-semibold">
            {needsReservationPayment
              ? "Reservation payment needed"
              : needsFinalOnlinePayment
                ? "Remaining payment needed"
                : "Payment not completed"}
          </h2>
          <p className="mt-2 text-base leading-relaxed">
            {needsReservationPayment ? (
              <>
                Pay {formatCurrency(reservationAmount)} online to reserve
                this order. The remaining balance is due{" "}
                {finalPaymentMethod === "cash"
                  ? "in cash at pickup"
                  : "in a second online payment"}
                .
              </>
            ) : needsFinalOnlinePayment ? (
              <>
                Pay {formatCurrency(remainingBalance)} online to complete
                this reservation.
              </>
            ) : (
              <>
                This {formatCurrency(order.totalAmount)} transaction is
                still awaiting payment. You can pay for it now without
                placing a new order.
              </>
            )}
          </p>
        </section>
      )}

      <OrderDetails
        item={order}
        customerName={[user?.firstName, user?.lastName].filter(Boolean).join(" ")}
        customerAddress={user?.address}
        packages={packages}
        reviews={userReviews.filter((review) => {
          return review.orderID === order._id;
        })}
        onReviewSaved={() => {
          void queryClient.invalidateQueries({
            queryKey: ["user-reviews", user?._id],
          });
        }}
      />

      {showActionBar && (
        <motion.div
          initial={{opacity: 0, y: 48}}
          animate={{opacity: 1, y: 0}}
          transition={{type: "spring", stiffness: 260, damping: 28, delay: 0.1}}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border/50 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
        >
          <div className="mx-auto flex w-full max-w-7xl justify-end gap-2 px-4 py-3 md:px-6">
            {canCancel ? (
              <AlertDialogComponent
                action={handleCancelOrder}
                title="Cancel this order?"
                description="This order will be cancelled and cannot be restored. Are you sure you want to continue?"
                actionLabel="Cancel order"
              >
                <Button
                  type="button"
                  size="lg"
                  variant="destructive"
                  className="h-11 flex-1 gap-2 px-3 text-[0.95rem] sm:flex-none sm:px-5"
                >
                  <XCircle className="size-[1.125rem]" />
                  Cancel order
                </Button>
              </AlertDialogComponent>
            ) : showRefundAction && (
              <AlertDialogComponent
                action={async () => { if (canRequestRefund) await refundRequest.mutateAsync(orderId); }}
                title="Request a refund?"
                description="Send a refund request for this order."
                actionLabel="Request refund"
                isLoading={refundRequest.isPending}
              >
                <Button
                  type="button"
                  size="lg"
                  className="h-11 w-full px-5 text-[0.95rem] sm:w-auto"
                  loading={refundRequest.isPending}
                  disabled={!canRequestRefund}
                  aria-describedby={refundWindowExpired || refundStatusMessage ? "refund-availability" : undefined}
                >
                  Request refund
                </Button>
              </AlertDialogComponent>
            )}
            {showExchangeAction && (
              <Button asChild size="lg" className="h-11 flex-1 px-3 text-[0.95rem] sm:flex-none sm:px-5">
                <Link href={exchangePath(orderId, exchangeItemIndex)}>Request exchange</Link>
              </Button>
            )}
            {canPayNow && (
              <AlertDialogComponent
                action={() => router.push(`/dashboard/payment/status?order_id=${encodeURIComponent(order.referenceID ?? orderId)}`)}
                title="Continue to payment?"
                description="Open the payment page for this order."
                actionLabel="Pay now"
              >
                <Button type="button" size="lg" className="h-11 flex-1 gap-2 px-3 text-[0.95rem] sm:flex-none sm:px-5">
                  <CreditCard className="size-4" />
                  Pay now
                </Button>
              </AlertDialogComponent>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
}

function BackToOrdersButton() {
  return (
    <Link
      href="/dashboard/orders"
      className="inline-flex cursor-pointer items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ChevronLeft className="size-4" /> Back to orders
    </Link>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading order details">
      <div className="flex flex-wrap justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-4 w-24 bg-muted" />
          <Skeleton className="h-8 w-40 bg-muted" />
        </div>
      </div>
      <section className="min-w-0 space-y-4 rounded-lg border border-border/50 bg-background p-5 md:p-6">
        <Skeleton className="h-6 w-36" />
        <Skeleton className="h-12 w-full" />
      </section>
      <section className="min-w-0 space-y-4 rounded-lg border border-border/50 bg-background p-5 md:p-6">
        <Skeleton className="h-6 w-36" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </section>
      <section className="min-w-0 space-y-4 rounded-lg border border-border/50 bg-background p-5 md:p-6">
        <Skeleton className="h-6 w-40" />
        {Array.from({length: 4}, (_, field) => (
          <Skeleton key={field} className="h-10 w-full" />
        ))}
      </section>
    </div>
  );
}

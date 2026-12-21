"use client";

import {BackLink} from "@/components/ui/back-navigation";
import Link from "next/link";
import {useParams, useRouter} from "next/navigation";
import {motion} from "framer-motion";
import {isAxiosError} from "axios";
import {Info, SearchX} from "lucide-react";
import {fadeInUp} from "@/components/motion";
import {Button} from "@/components/ui/button";
import {Skeleton} from "@/components/ui/skeleton";
import {cn} from "@/lib/utils";
import {OrderDamageCases} from "@/features/damage/DamageCases";
import {OrderDetails} from "@/features/user-dashboard/orders/components/OrderDetails";
import {canExchangeUnit, exchangePath} from "@/features/user-dashboard/orders/exchangePicker";
import {
  cancelOrderService,
  fetchOrderByIdService,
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
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {ONLINE_PAYMENT_METHODS} from "@/features/user-dashboard/payment/types/IPaymongo";
import {usePackages} from "@/features/admin-dashboard/packages/hooks/usePackages";
import {useNotification} from "@/components/ui/alert";

const PAYABLE_METHODS = [...ONLINE_PAYMENT_METHODS, "online"];
const orderCanvas = "order-detail-typography min-w-0 space-y-6";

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
    order && cancellableStatuses.includes(order.status) &&
      !(order.type === "purchase" && order.damagePenaltyRentId) &&
      !(order.returnInspectionRequired && (order.status === "active" || order.status === "overdue")),
  );

  const fullyPaid = order?.payment?.status === "paid" || Boolean(order?.payment?.paidAt);
  const showExchangeNote = order?.type === "purchase" && fullyPaid &&
    (order.status === "cancelled" || order.status === "received");
  const exchangeItemIndex = order?.type === "purchase"
    ? order.items.findIndex((_, index) => canExchangeUnit(order, index))
    : -1;
  const showActionBar = canPayNow || canCancel;
  const canUseQuickPay = process.env.NEXT_PUBLIC_QUICKPAY_ENABLED === "true" &&
    needsOnlinePayment && order?.type === "purchase" && !order.damagePenaltyRentId &&
    Number.isInteger(Number(order.totalAmount)) && order.totalAmount >= 100 && order.totalAmount <= 50000;

  // The package a package order belongs to is resolved from the package list.
  const {data: packages = []} = usePackages();

  const backToOrdersAction = (
    <BackLink href="/dashboard/orders">Back to orders</BackLink>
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="break-all text-2xl font-semibold sm:text-3xl">
              {order.referenceID}
            </h1>
          </div>
        </motion.div>
      </div>
      {order.status === "cancelled" && order.cancellationReason && (
        <p className="text-sm text-muted-foreground">Cancellation reason: {order.cancellationReason}</p>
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
          <p className="text-base leading-relaxed text-primary">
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
          {canUseQuickPay && (
            <Button asChild className="mt-3">
              <Link href={`/dashboard/payment/quickpay?order_id=${encodeURIComponent(order.referenceID ?? orderId)}`}>
                Pay with QuickPay
              </Link>
            </Button>
          )}
        </section>
      )}

      <OrderDamageCases orderId={order._id ?? orderId} />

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

      {(showExchangeNote || exchangeItemIndex >= 0) && (
        <section aria-label="Order exchange" className="flex flex-col gap-3 rounded-lg border border-border/60 bg-background px-4 py-3.5 sm:flex-row sm:items-center">
          {showExchangeNote && (
            <p className="flex min-w-0 flex-1 items-start gap-3 text-sm font-semibold text-primary">
              <Info aria-hidden className="mt-0.5 size-5 shrink-0" />
              Fully paid purchases can be exchanged for a different in-stock outfit in the same category. Pay any price increase at handover. Lower-priced replacements have no refund.
            </p>
          )}
          {exchangeItemIndex >= 0 && (
            <Button asChild variant="default" size="lg" className="self-end sm:ml-auto sm:self-auto">
              <Link href={exchangePath(orderId)}>Request exchange</Link>
            </Button>
          )}
        </section>
      )}

      {showActionBar && (
        <motion.div
          initial={{opacity: 0, y: 48}}
          animate={{opacity: 1, y: 0}}
          transition={{type: "spring", stiffness: 260, damping: 28, delay: 0.1}}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border/50 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
        >
          <div className="mx-auto flex w-full max-w-7xl justify-end gap-2 px-4 py-3 md:px-6">
            {canCancel && (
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
                  Cancel order
                </Button>
              </AlertDialogComponent>
            )}
            {canPayNow && (
              <Button
                type="button"
                size="lg"
                className="h-11 flex-1 gap-2 px-3 text-[0.95rem] sm:flex-none sm:px-5"
                onClick={() => router.push(`/dashboard/payment/status?order_id=${encodeURIComponent(order.referenceID ?? orderId)}`)}
              >
                Pay now
              </Button>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
}

function BackToOrdersButton() {
  return (
    <BackLink href="/dashboard/orders">Back to orders</BackLink>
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

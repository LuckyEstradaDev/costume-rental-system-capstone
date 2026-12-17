"use client";

import {PaymentMethodDisplay} from "@/features/user-dashboard/payment/components/PaymentMethodDisplay";
import {useState} from "react";
import Image from "next/image";
import {useParams, useRouter} from "next/navigation";
import {
  ArrowLeft,
  Banknote,
  CalendarClock,
  CalendarDays,
  CircleCheck,
  ClipboardList,
  Clock3,
  Coins,
  CreditCard,
  MapPin,
  MessageSquare,
  UserRound,
  SearchX,
  CheckCircle2,
  Package,
  Pencil,
  Plus,
  XCircle,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {api} from "@/lib/axios";
import {StatusBadge} from "@/components/ui/status-badge";
import {Button} from "@/components/ui/button";
import {
  AdminPageHeader,
  AdminPageTitle,
} from "@/features/admin-dashboard/components/AdminPageHeader";
import {Skeleton} from "@/components/ui/skeleton";
import {
  calculateReservationAmount,
  formatCurrency,
  formatReadableDate,
  formatReadableDateTime,
  formatStatusLabel,
  getRemainingBalance,
} from "@/lib/formatters";
import {isOrderReference, normalizeReference} from "@/lib/reference-path";
import {EmptyState} from "@/components/ui/empty-state";
import {getOrderProgressDates, OrderProgress} from "@/features/reusable/OrderProgress";
import {OrderDetailField, OrderDetailPanel} from "@/features/reusable/OrderDetailPanel";
import {formatAddress} from "@/features/address/utils/formatAddress";
import {AdminOrderStatusBadge} from "@/features/admin-dashboard/orders-tab/components/AdminOrderStatusBadge";
import {DamageInspectionDialog} from "@/features/damage/DamageInspectionDialog";
import {OrderDamageCases} from "@/features/damage/DamageCases";
import {CancelDamagedReservation} from "@/features/damage/CancelDamagedReservation";
import {damageError, damageOrderPath, refreshDamage, useInspectionContext, useOrderDamageDetails} from "@/features/damage/damageApi";
import {PurchaseExchanges} from "@/features/user-dashboard/orders/components/PurchaseExchanges";
import {
  fetchAdminOrderByIdService,
  markAdminOrderPaymentPaidService,
  updateAdminOrderStatusService,
} from "@/features/admin-dashboard/orders-tab/services/adminOrderService";
import type {
  AdminOrderItem,
  AdminOrderStatus,
} from "@/features/admin-dashboard/orders-tab/types/IAdminOrder";
import {getSafeAdminOrderImageSrc} from "@/features/admin-dashboard/orders-tab/utils/image";
import {
  groupItemsByPackage,
  resolveOrderPackages,
} from "@/lib/package-identity";
import {usePackages} from "@/features/admin-dashboard/packages/hooks/usePackages";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import PaymentModal from "@/features/admin-dashboard/orders-tab/components/PaymentModal";
import SecurityDepositModal from "@/features/admin-dashboard/security-deposit/components/SecurityDepositModal";
import {canEditDeposit, type DepositInput, type ISecurityDeposit} from "@/features/admin-dashboard/security-deposit/types/ISecurityDeposit";
import {TYPE_OPTIONS} from "@/features/admin-dashboard/security-deposit/constants";
import {updateRentSecurityDepositService} from "@/features/admin-dashboard/security-deposit/services/securityDepositService";
import {useNotification} from "@/components/ui/alert";
import {AlertDialogComponent} from "@/components/AlertDialog";

const getStatuses = (
  order: AdminOrderItem,
  isPaymentPaid: boolean,
  hasSecurityDeposit: boolean,
) => {
  if (order.damagePenaltyRentId) return [];
  const isRent = order.type === "rent";
  const isCash = order.payment?.method === "cash";
  const reservation = order.payment?.reservation;
  const isReservation = Boolean(reservation?.requested);
  const reservationPaid = reservation?.status === "paid";
  const cashReservation = reservation?.method === "cash";
  const cashReservationApproved =
    cashReservation && reservation?.status === "approved";
  const canGoReady = !isReservation || reservationPaid;

  if (isRent) {
    if (order.status === "pending") {
      return [
        ...(cashReservation && reservation?.status === "pending"
          ? ["reserved"]
          : []),
        ...(canGoReady ? ["ready"] : []),
        "cancelled",
      ] as AdminOrderStatus[];
    }

    if (order.status === "reserved") {
      return [
        ...(reservationPaid || cashReservationApproved ? ["ready"] : []),
        "cancelled",
      ] as AdminOrderStatus[];
    }

    if (order.status === "ready") {
      return [
        ...(isPaymentPaid && hasSecurityDeposit ? ["active"] : []),
        "cancelled",
      ] as AdminOrderStatus[];
    }

    if (order.status === "active" || order.status === "overdue") {
      return ["returned", "cancelled"] as AdminOrderStatus[];
    }

    return [] as AdminOrderStatus[];
  }

  if (order.status === "pending") {
    return [
      ...(cashReservation && reservation?.status === "pending"
        ? ["reserved"]
        : []),
      ...((isCash || isPaymentPaid) && canGoReady ? ["ready"] : []),
      "cancelled",
    ] as AdminOrderStatus[];
  }

  if (order.status === "reserved") {
    return [
      ...(reservationPaid || cashReservationApproved ? ["ready"] : []),
      "cancelled",
    ] as AdminOrderStatus[];
  }

  if (order.status === "ready") {
    return [
      ...(isPaymentPaid ? ["received"] : []),
      "cancelled",
    ] as AdminOrderStatus[];
  }

  return [] as AdminOrderStatus[];
};

const getStatusActionLabel = (status: AdminOrderStatus) => {
  const labels: Record<AdminOrderStatus, string> = {
    pending: "Mark pending",
    reserved: "Confirm reservation payment",
    ready: "Ready for fitting",
    received: "Received",
    exchanged: "Exchanged",
    active: "Set active rent",
    overdue: "Mark overdue",
    returned: "Mark as returned",
    cancelled: "Cancel order",
  };

  return labels[status];
};

const getCustomerName = (order: AdminOrderItem) => {
  if (!order.user) {
    return "Unknown customer";
  }

  return `${order.user.firstName} ${order.user.lastName}`;
};

function SkeletonFactTile() {
  return (
    <div className="space-y-2 py-2">
      <Skeleton className="h-3 w-24 rounded-md" />
      <Skeleton className="h-5 w-40 rounded-md" />
    </div>
  );
}

function OrderDetailsSkeleton() {
  return (
    <div className="-m-6 min-h-[calc(100vh-4.5rem)] space-y-6 bg-muted p-6">
      <AdminPageHeader
        title={<AdminPageTitle icon={Package}>Order details</AdminPageTitle>}
      />

      <div className="flex flex-col items-start gap-3">
        <Skeleton className="h-8 w-36 rounded-md" />
        <Skeleton className="h-9 w-48 rounded-md" />
      </div>

      <div className="space-y-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-9 w-52" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>

      <div className="space-y-5">
        <Skeleton className="h-7 w-40 rounded-md" />
        <Skeleton className="h-16 w-full rounded-md" />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="col-span-full space-y-5">
          <Skeleton className="h-7 w-32 rounded-md" />
          {Array.from({length: 2}, (_, index) => (
            <div key={index} className="flex items-center gap-4">
              <Skeleton className="size-16 shrink-0 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-5 w-2/5 rounded-md" />
                <Skeleton className="h-4 w-1/2 rounded-md" />
              </div>
              <Skeleton className="h-5 w-24 rounded-md" />
            </div>
          ))}
        </div>
        {Array.from({length: 2}, (_, index) => (
          <div key={index} className="space-y-5">
            <Skeleton className="h-7 w-40 rounded-md" />
            <div className="grid gap-4 sm:grid-cols-2">
              {Array.from({length: 4}, (_, field) => <SkeletonFactTile key={field} />)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function AdminOrderDetailsPage() {
  const client = useQueryClient();
  const router = useRouter();
  const params = useParams<{orderId: string}>();
  const orderId = normalizeReference(params.orderId);
  const isValidOrderReference = isOrderReference(orderId);
  const {notify} = useNotification();

  const {
    data: order = null,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["admin-order", orderId],
    queryFn: () => fetchAdminOrderByIdService(orderId),
    enabled: isValidOrderReference,
  });

  // Package orders only store their costumes, so the package they belong to is
  // resolved from the package list.
  const {data: packages = []} = usePackages();
  const inspection = useInspectionContext(order?._id);
  const depositSettlement = inspection.data?.depositSettlement;
  const depositAppliedCents = depositSettlement
    ? depositSettlement.cashDepositCents - depositSettlement.returnedCents
    : 0;
  const damage = useOrderDamageDetails(order?._id ?? "");
  const handout = useMutation({
    mutationFn: (id: string) => api.post(`${damageOrderPath(id)}/penalty/handover`),
    onSuccess: () => refreshDamage(client),
    onError: (error) => notify({title: "Could not record handout", description: damageError(error), variant: "error"}),
  });

  const updateAdminOrderStatusMutation = useMutation({
    mutationFn: updateAdminOrderStatusService,
    onSuccess: (_data, variables) => {
      client.invalidateQueries({queryKey: ["admin-order"]});
      client.invalidateQueries({queryKey: ["admin-orders"]});
      client.invalidateQueries({queryKey: ["dashboard-orders"]});
      client.invalidateQueries({queryKey: ["dashboard-rents"]});
      client.invalidateQueries({queryKey: ["payments"]});
      client.invalidateQueries({queryKey: ["outfits"]});
      client.invalidateQueries({queryKey: ["outfit-stats"]});
      notify({
        title: "Order status updated",
        description: `Order status is now ${formatStatusLabel(variables.status, order?.type)}.`,
        variant: "success",
      });
    },
    onError: () => {
      notify({
        title: "Status update failed",
        description: "Unable to update order status. Please try again.",
        variant: "error",
      });
    },
  });

  const updateRentSecurityDepositMutation = useMutation({
    mutationFn: updateRentSecurityDepositService,
    onSuccess: () => {
      client.invalidateQueries({queryKey: ["admin-order"]});
      client.invalidateQueries({queryKey: ["damage", "inspection"]});
      notify({
        title: "Security deposit updated",
        description: "The security deposit has been successfully updated.",
        variant: "success",
      });
    },
    onError: (error) => {
      notify({title: "Deposit could not be saved", description: damageError(error), variant: "error"});
      client.invalidateQueries({queryKey: ["admin-order"]});
      client.invalidateQueries({queryKey: ["damage", "inspection"]});
    },
  });

  const markAdminOrderPaymentPaidMutation = useMutation({
    mutationFn: markAdminOrderPaymentPaidService,
    onSuccess: () => {
      client.invalidateQueries({queryKey: ["admin-order"]});
      client.invalidateQueries({queryKey: ["admin-orders"]});
      client.invalidateQueries({queryKey: ["dashboard-orders"]});
      client.invalidateQueries({queryKey: ["dashboard-rents"]});
      client.invalidateQueries({queryKey: ["payments"]});
    },
  });

  const [isUpdating, setIsUpdating] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isCashDialogOpen, setIsCashDialogOpen] = useState(false);
  const [cashAmount, setCashAmount] = useState("");
  const [cashError, setCashError] = useState("");
  const [depositTarget, setDepositTarget] = useState<string | null>(null);

  const handleSecurityDepositSubmit = async (
    securityDepositData: DepositInput,
  ) => {
    if (!order) {
      return;
    }

    if (securityDepositData.type === "Cash") {
      const amount = Number(securityDepositData.amount);
      if (String(securityDepositData.amount).trim() === "" || amount < 0 ||
          !Number.isSafeInteger(Math.round(amount * 100)) || Math.round(amount * 100) / 100 !== amount) {
        notify({
          title: "Invalid deposit amount",
          description: "Deposit amount must be a non-negative number.",
          variant: "warning",
        });
        return;
      }

      securityDepositData = {...securityDepositData, amount: amount};
    }

    updateRentSecurityDepositMutation.mutate({
      id: order._id,
      depositId: depositTarget ?? undefined,
      securityDepositData,
    }, {onSuccess: () => setDepositTarget(null)});
  };

  const handleStatusChange = async (status: AdminOrderStatus) => {
    if (!order) {
      return;
    }

    setIsUpdating(true);
    setErrorMessage("");

    try {
      await updateAdminOrderStatusMutation.mutateAsync({
        orderId: order._id,
        status,
      });
      // Always preserve the payment data - merge new status data with existing payment
      // Since we're not refetching, manually update the UI state
      // This is a mutation, would ideally use useMutation in a full TanStack setup
    } catch {
      setErrorMessage("Unable to update order status.");
    }

    setIsUpdating(false);
  };

  const handleMarkPaymentPaid = async (
    cash?: number,
    paymentMethod?: string,
  ) => {
    if (!order) {
      return;
    }

    setIsUpdating(true);
    setErrorMessage("");

    try {
      await markAdminOrderPaymentPaidMutation.mutateAsync({
        orderId: order._id,
        method:
          paymentMethod ||
          order.payment?.method ||
          order.paymentMethod ||
          "unknown",
        cash,
      });
      setIsCashDialogOpen(false);
      setCashAmount("");
      setCashError("");
    } catch {
      setErrorMessage("Unable to mark payment as paid.");
    }

    setIsUpdating(false);
  };

  const handlePaidButtonClick = () => {
    if (!order || order.status === "cancelled") {
      return;
    }

    if (order.payment?.method === "cash") {
      setCashAmount(String(amountDue));
      setCashError("");
      setIsCashDialogOpen(true);
      return;
    }

    void handleMarkPaymentPaid();
  };

  const handleConfirmCashPayment = async () => {
    if (!order) {
      return;
    }

    const cash = Number(cashAmount);

    if (!Number.isFinite(cash) || cash < amountDue) {
      setCashError("Cash must be at least the remaining balance.");
      return;
    }

    await handleMarkPaymentPaid(cash, "cash");
  };

  const backToOrdersAction = (
    <Button
      type="button"
      variant="outline"
      onClick={() => router.push("/admin/orders")}
    >
      <ArrowLeft className="size-4" />
      Back to orders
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
    return <OrderDetailsSkeleton />;
  }

  if (!order || isError) {
    return (
      <div>
        {backToOrdersAction}
        <EmptyState icon={SearchX} title={isError ? "Unable to load order" : "Order not found"} />
      </div>
    );
  }

  const resolved = resolveOrderPackages(order, packages);
  const packageGroups = groupItemsByPackage(order.items, resolved);
  // Single source of truth for payment status - falls back to paidAt
  // when payment.status hasn't been explicitly set. All paid/refunded
  // checks below use this instead of reading order.payment?.status
  // directly, so purchase and rent orders behave identically.
  const paymentStatus =
    order.payment?.status || (order.payment?.paidAt ? "paid" : "pending");
  const isPaymentPaid = paymentStatus === "paid" || Boolean(order.payment?.paidAt);
  const isRent = order.type === "rent";
  const deposits = [
    ...(order.securityDeposit ? [{id: "primary", deposit: order.securityDeposit}] : []),
    ...(order.additionalSecurityDeposits ?? []).flatMap((deposit) =>
      deposit.depositId ? [{id: deposit.depositId, deposit}] : []),
  ];
  const hasSecurityDeposit = deposits.length > 0;
  const reservation = order.payment?.reservation;
  const isReservation = Boolean(reservation?.requested);
  const reservationPaid = reservation?.status === "paid";
  const isLegacyCashReservation = reservation?.method === "cash" && reservation.status === "approved";
  const reservationAmount = Number(
    reservation?.amount ?? calculateReservationAmount(order.totalAmount),
  );
  const remainingBalance = getRemainingBalance(order.totalAmount, reservationAmount);
  const amountDue = reservationPaid ? remainingBalance : order.totalAmount;
  const finalPaymentMethod = order.payment?.method;
  const canMarkPaymentPaid =
    order.status === "ready" &&
    !isPaymentPaid &&
    finalPaymentMethod === "cash" &&
    (!isReservation || reservationPaid || reservation?.status === "approved") &&
    (!isRent || hasSecurityDeposit);
  const cashValue = Number(cashAmount);
  const cashChange =
    Number.isFinite(cashValue) && cashValue >= amountDue
      ? cashValue - amountDue
      : 0;
  const recordedReservationPayment =
    isReservation && !isLegacyCashReservation &&
    (reservationPaid || Boolean(reservation?.paidAt) ||
      reservation?.status === "forfeited" ||
      (reservation?.method !== "cash" && reservation?.status === "refunded"));

  const paymentReadiness = (() => {
    if (order.status === "cancelled") {
      return {
        title: "Order cancelled",
        description: "No further payment is required for this order.",
      };
    }

    if (isPaymentPaid) {
      return {
        title: "Payment complete",
        description: null,
      };
    }

    if (reservation?.method === "cash" && reservation.status === "pending") {
      return {
        title: "Awaiting staff approval",
        description:
          "Collect the reservation fee and confirm receipt to hold stock. The remaining balance is due at pickup.",
      };
    }

    if (
      isReservation &&
      !reservationPaid &&
      reservation?.status !== "approved"
    ) {
      return {
        title: "Reservation payment required",
        description:
          "The reservation must be paid before this order can move forward.",
      };
    }

    if (isRent && order.status === "ready" && !hasSecurityDeposit) {
      return {
        title: "Security deposit required",
        description:
          "Record the security deposit before collecting the remaining payment.",
      };
    }

    if (canMarkPaymentPaid) {
      return {
        title: "Ready to collect payment",
        description:
          "The order has met its requirements and the balance can now be collected.",
      };
    }

    if (reservation?.method === "cash" && reservation.status === "approved") {
      return {
        title: "Cash reservation approved",
        description: "Stock is held. Collect the full amount at pickup.",
      };
    }

    return {
      title: "Payment pending",
      description:
        "Complete the current fulfillment step before collecting payment.",
    };
  })();

  const reservationBlocked = Boolean(inspection.data?.reservationDamage.length) && order.status !== "cancelled";
  const handoverRecorded = Boolean(inspection.data?.evidence.length);

  // Keep action eligibility centralized, then place contextual controls in
  // their sections and the primary next step in the fixed bar.
  const canManageDeposits = isRent && inspection.data && !inspection.data.returnPending &&
    !inspection.data.depositSettlement && (order.status === "ready" ||
      (hasSecurityDeposit && (order.status === "active" || order.status === "overdue")));
  const actions: OrderAction[] = [
    ...(damage.data?.penalty?.paidAt && !damage.data.penalty.handedOverAt &&
      damage.data.cases.some((entry) => entry.condition === "purchased") ? [{
        key: "damage-handout", icon: Package, label: "Handout to Customer", primary: true,
        confirmationTitle: "Confirm outfit handout?",
        confirmationDescription: "Confirm that the customer received the purchased outfits.",
        disabled: handout.isPending,
        onClick: async () => { await handout.mutateAsync(order._id); },
      }] : []),
    ...(canManageDeposits && !hasSecurityDeposit ? [{
      key: "deposit", icon: Plus, label: "Set deposit",
      onClick: () => setDepositTarget("primary"),
    }] : []),
    ...(canMarkPaymentPaid && !reservationBlocked
      ? [
          {
            key: "mark-paid",
            icon: CheckCircle2,
            label: "Mark as paid",
            primary: true,
            onClick: handlePaidButtonClick,
          },
        ]
      : []),
    ...getStatuses(order, isPaymentPaid, hasSecurityDeposit)
      .filter((status) => !reservationBlocked &&
        !(status === "cancelled" && isRent && (handoverRecorded || inspection.data?.returnPending) &&
          (order.status === "active" || order.status === "overdue")))
      .map((status) => ({
      key: `status-${status}`,
      icon: status === "cancelled" ? XCircle : CheckCircle2,
      label: getStatusActionLabel(status),
      destructive: status === "cancelled",
      primary: status === "ready" || status === "reserved",
      confirmationDescription: status === "reserved"
        ? `Confirm that you received the ${formatCurrency(reservationAmount)} cash reservation fee. The remaining ${formatCurrency(remainingBalance)} is due at pickup.`
        : undefined,
      disabled: isUpdating || order.status === status || (status === "received" && !handoverRecorded) ||
        ((status === "active" || status === "returned") && !inspection.data),
      onClick: () => handleStatusChange(status),
    })),
  ];

  const cancelAction = actions.find(
    (action) => action.key === "status-cancelled",
  );
  const primaryActions = actions.filter(
    (action) =>
      action.key !== "status-cancelled" &&
      (action.key !== "deposit" || !hasSecurityDeposit),
  );

  return (
    <div
      className={cn(
        "order-detail-typography -m-6 min-h-[calc(100vh-4.5rem)] space-y-6 bg-muted p-6",
        primaryActions.length > 0 && "pb-28",
      )}
    >
      <AdminPageHeader
        title={<AdminPageTitle icon={Package} className="order-detail-page-title">Order details</AdminPageTitle>}
      />

      <div className="space-y-5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => router.push("/admin/orders")}
        >
          <ArrowLeft />
          Back to orders
        </Button>
        <div>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="break-all text-2xl font-semibold text-primary sm:text-3xl">
              {order.referenceID}
            </h1>
          </div>
        </div>
      </div>

      {errorMessage && (
        <div className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {errorMessage}
        </div>
      )}

      <section className="overflow-hidden rounded-lg border border-border/50 bg-background">
        <div className="bg-primary px-5 py-6 text-white md:px-6">
          {paymentReadiness.title !== "Order cancelled" && (
            <h2 className="text-3xl font-semibold md:text-4xl">{paymentReadiness.title}</h2>
          )}
          {paymentReadiness.description && (
            <p className={cn("max-w-2xl text-base leading-relaxed text-white/70", paymentReadiness.title !== "Order cancelled" && "mt-3")}>
              {paymentReadiness.description}
            </p>
          )}
        </div>
      </section>

      <section className="space-y-6 rounded-lg border border-border/50 bg-background p-5 md:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-semibold text-primary md:text-2xl">
              Order progress
            </h2>
            <AdminOrderStatusBadge status={order.status} type={order.type} />
          </div>
          {cancelAction && (
            <OrderActionButton action={cancelAction} isUpdating={isUpdating} />
          )}
        </div>
        {inspection.isError && <p role="alert" className="text-destructive">Unable to load garment inspection.</p>}
        {reservationBlocked && inspection.data?.reservationDamage.some(({state}) => state === "missing") &&
          <CancelDamagedReservation orderId={order._id} savedReason={inspection.data.cancellationReason} />}
        {reservationBlocked && inspection.data?.reservationDamage.every(({state}) => state === "checking") &&
          <p className="text-sm text-muted-foreground">A reserved garment is being inspected.</p>}
        {order.status === "cancelled" && order.cancellationReason &&
          <p>Cancellation reason: {order.cancellationReason}</p>}
        {order.status === "ready" && !reservationBlocked && inspection.data && (
          handoverRecorded ? <p className="text-sm text-muted-foreground">Handover photos recorded.</p>
            : !isRent && <DamageInspectionDialog orderId={order._id} items={order.items} context={inspection.data} mode="handover" />
        )}
        <OrderProgress
          type={order.type}
          status={order.status}
          paymentMethod={finalPaymentMethod}
          isPaymentPaid={isPaymentPaid}
          cancelledFrom={order.cancelledFrom}
          hasSecurityDeposit={hasSecurityDeposit}
          isReservationRequested={isReservation}
          isReservationConfirmed={
            reservationPaid ||
            Boolean(reservation?.paidAt) ||
            (reservation?.method === "cash" && reservation.status === "approved")
          }
          dates={getOrderProgressDates(order)}
          nowrap
        />
      </section>

      {order.type === "purchase" && <PurchaseExchanges order={order} staff />}
      <OrderDamageCases orderId={order._id} staff />

      <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="col-span-full rounded-lg border border-border/50 bg-background p-5 md:p-6">
          <h2 className="text-xl font-semibold text-primary md:text-2xl">Order contents</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left">
              <thead className="text-sm text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-medium">Item</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Qty × price</th>
                  <th scope="col" className="py-2 pl-4 text-right font-medium">Total</th>
                </tr>
              </thead>
              {packageGroups ? packageGroups.map((group, groupIndex) => (
                <tbody key={`${group.identity.packageId}-${groupIndex}`}>
                  <tr>
                    <th scope="rowgroup" colSpan={3} className="py-2 text-sm font-semibold text-primary">
                      {group.identity.name}
                    </th>
                  </tr>
                  {group.items.map((item, index) => (
                    <AdminOrderItemRow key={`${item.outfitId}-${item.variantId}-${index}`} item={item} />
                  ))}
                </tbody>
              )) : (
                <tbody>
                  {order.items.map((item, index) => (
                    <AdminOrderItemRow key={`${item.outfitId}-${item.variantId}-${index}`} item={item} />
                  ))}
                </tbody>
              )}
            </table>
          </div>
          <dl className="mt-4 space-y-2 border-t border-border/50 pt-4 text-sm text-primary">
            {recordedReservationPayment && (
              <>
                <div className="flex items-center justify-between gap-4">
                  <dt>Reservation payment</dt>
                  <dd className="tabular-nums">{formatCurrency(reservationAmount)}</dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt>Final payment</dt>
                  <dd className="tabular-nums">{formatCurrency(remainingBalance)}</dd>
                </div>
              </>
            )}
            <div className="flex items-center justify-between gap-4 font-semibold text-primary">
              <dt>{recordedReservationPayment ? "Total payment" : "Order total"}</dt>
              <dd className="tabular-nums">{formatCurrency(order.totalAmount)}</dd>
            </div>
            {order.damagePenaltyRentId && <>
              <div className="flex justify-between gap-4"><dt>Rental credit</dt>
                <dd>−{formatCurrency((order.damageRentalCreditCents ?? 0) / 100)}</dd>
              </div>
              <div className="flex justify-between gap-4"><dt>Damage purchase settlement</dt>
                <dd>{formatCurrency(order.totalAmount - (order.damageRentalCreditCents ?? 0) / 100)}</dd>
              </div>
            </>}
          </dl>
        </section>

        <OrderDetailPanel title="Customer details" singleColumn>
          <OrderDetailField icon={UserRound} label="Customer" value={getCustomerName(order)} />
          <OrderDetailField icon={MapPin} label="Customer address" value={formatAddress(order.address ?? order.user?.address) || "Not provided"} />
          <OrderDetailField
            icon={MessageSquare} label="Customer notes"
            value={order.notes?.trim() || "No notes provided"}
          />
        </OrderDetailPanel>

        <OrderDetailPanel title="Transaction details" singleColumn>
          <OrderDetailField icon={ClipboardList} label="Order type" value={isRent ? "Rental" : "Purchase"} />
          <OrderDetailField icon={CreditCard} label="Payment method" value={<PaymentMethodDisplay method={finalPaymentMethod ?? order.paymentMethod} />} />
          {(paymentStatus === "refunded" ||
            (paymentReadiness.title !== "Payment complete" && paymentReadiness.title !== "Payment pending")) && (
              <OrderDetailField icon={CircleCheck} label="Payment status" value={<PaymentStatusBadge status={paymentStatus} />} />
            )}
          {order.payment?.cash !== undefined && (
            <OrderDetailField icon={Banknote} label="Cash received" value={formatCurrency(order.payment.cash)} />
          )}
          {order.payment?.change !== undefined && (
            <OrderDetailField icon={Coins} label="Change" value={formatCurrency(order.payment.change)} />
          )}
        </OrderDetailPanel>

        {isRent && (
          <OrderDetailPanel title="Rental schedule" singleColumn className={!isReservation ? "col-span-full" : undefined}>
            <OrderDetailField icon={CalendarDays} label="Event date" value={order.eventDate ? formatReadableDate(order.eventDate) : "Not set"} />
            <OrderDetailField icon={CalendarClock} label="Due date" value={order.duedate ? formatReadableDateTime(order.duedate) : "Not available yet"} />
          </OrderDetailPanel>
        )}

        {isReservation && (
          <OrderDetailPanel title="Reservation details" singleColumn className={!isRent ? "col-span-full" : undefined}>
            <OrderDetailField icon={CreditCard} label="Reservation method" value={<PaymentMethodDisplay method={reservation?.method} />} />
            <OrderDetailField icon={CircleCheck} label="Reservation status" value={<PaymentStatusBadge status={reservation?.status} />} />
            {!isLegacyCashReservation && !recordedReservationPayment && (
              <OrderDetailField icon={Banknote} label="Reservation fee" value={formatCurrency(reservationAmount)} />
            )}
            {reservation?.deadlineAt && (
              <OrderDetailField icon={Clock3} label="Payment deadline" value={formatReadableDateTime(reservation.deadlineAt)} />
            )}
          </OrderDetailPanel>
        )}

        {isRent && (
          <OrderDetailPanel title="Security deposit" customContent className="col-span-full"
            action={canManageDeposits && order.securityDeposit && canEditDeposit(order.securityDeposit) && (
                <Button variant="outline" onClick={() => setDepositTarget("primary")}>
                  <Pencil aria-hidden /> Edit deposit
                </Button>
            )}>
            <div>
              {hasSecurityDeposit ? (
                <>
                  <div className="space-y-4">
                    {deposits.map(({id, deposit}) => (
                      <div key={id} className="space-y-2 border-b border-border/50 pb-3 last:border-0">
                        <DepositSummary deposit={deposit} />
                        {id !== "primary" && canManageDeposits && canEditDeposit(deposit) && (
                          <Button variant="outline" size="sm" onClick={() => setDepositTarget(id)}>
                            <Pencil aria-hidden /> Edit deposit
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                  {depositSettlement && <dl className="mt-4 grid gap-y-4">
                    {depositAppliedCents > 0 && (
                      <OrderDetailField icon={Coins} label={inspection.data?.rentalPenaltyPolicy ? "Applied to damage purchase" : "Applied to damage fees"}
                        value={formatCurrency(depositAppliedCents / 100)} />
                    )}
                    <OrderDetailField icon={Banknote} label="Cash returned" value={formatCurrency(depositSettlement.returnedCents / 100)} />
                  </dl>}
                </>
              ) : (
                <div>
                  <p className="text-base font-medium text-primary">
                    Deposit not recorded
                  </p>
                  <p className="mt-1 text-base leading-relaxed text-muted-foreground">
                    Add the required security deposit before the rental is
                    released.
                  </p>
                </div>
              )}
            </div>
          </OrderDetailPanel>
        )}
      </div>

      <PaymentModal
        isCashDialogOpen={isCashDialogOpen}
        setIsCashDialogOpen={setIsCashDialogOpen}
        cashAmount={cashAmount}
        setCashAmount={setCashAmount}
        cashError={cashError}
        setCashError={setCashError}
        handleConfirmCashPayment={handleConfirmCashPayment}
        amountDue={amountDue}
        cashChange={cashChange}
        isUpdating={isUpdating}
      />

      {isRent && depositTarget && (
        <SecurityDepositModal
          key={depositTarget}
          deposit={deposits.find(({id}) => id === depositTarget)?.deposit}
          isSaving={updateRentSecurityDepositMutation.isPending}
          isSecurityDepositDialogOpen
          setIsSecurityDepositDialogOpen={(open) => { if (!open) setDepositTarget(null); }}
          handleSecurityDepositSubmit={handleSecurityDepositSubmit}
        />
      )}

      {primaryActions.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border/50 bg-background/95 backdrop-blur md:left-72">
          <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 md:px-6">
            <p className="mr-auto hidden text-sm text-muted-foreground sm:block">
              Next order action
            </p>
            {primaryActions.map((action) => {
              const mode = action.key === "status-active" ? "handover" : action.key === "status-returned" ? "return" : undefined;
              const context = inspection.data;
              return <OrderActionButton key={action.key} action={action} isUpdating={isUpdating} primary
                renderTrigger={mode && context ? (trigger) => <DamageInspectionDialog
                  orderId={order._id} items={order.items} context={context} mode={mode} trigger={trigger}
                  activateRental={mode === "handover" ? () => updateAdminOrderStatusMutation.mutateAsync({
                    orderId: order._id, status: "active",
                  }) : undefined}
                /> : undefined}
              />;
            })}
          </div>
        </div>
      )}
    </div>
  );
}

type AdminOrderItemRowProps = {
  item: AdminOrderItem["items"][number];
};

function AdminOrderItemRow({item}: AdminOrderItemRowProps) {
  const unitPrice = Number(item.price);
  const itemTotal = unitPrice * item.quantity;

  return (
    <tr>
      <td className="py-2 pr-4">
        <div className="flex items-center gap-3">
          <div className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-muted">
            <Image
              src={getSafeAdminOrderImageSrc(item.imageURL)}
              alt={item.name || "Order item"}
              fill
              className="object-cover"
            />
          </div>
          <span className="text-base font-semibold text-primary">{item.name}</span>
          <span className="text-sm text-muted-foreground">
            {[item.category, item.size, item.color].filter(Boolean).join(" · ")}
          </span>
        </div>
      </td>
      <td className="px-4 py-2 text-right text-sm tabular-nums text-primary">
        {item.quantity} × {formatCurrency(unitPrice)}
      </td>
      <td className="py-2 pl-4 text-right text-base font-semibold tabular-nums text-primary">
        {formatCurrency(itemTotal)}
      </td>
    </tr>
  );
}

function PaymentStatusBadge({status}: {status?: string}) {
  return <StatusBadge status={status === "refunded" ? "reversed" : status} />;
}

function DepositSummary({deposit}: {deposit: ISecurityDeposit}) {
  const typeMeta = TYPE_OPTIONS.find((option) => option.value === deposit.type);
  const depositValue =
    deposit.type === "Cash"
      ? formatCurrency(Number(deposit.status === "Returned" ? deposit.returnedAmount ?? deposit.amount : deposit.amount))
      : deposit.IDType;

  return (
    <dl className="grid gap-y-4">
      <OrderDetailField icon={CreditCard} label="Type" value={typeMeta?.label ?? deposit.type} />
      <OrderDetailField
        icon={deposit.type === "Cash" ? Banknote : ClipboardList}
        label={deposit.type === "Cash" ? "Amount" : "ID type"}
        value={depositValue}
      />
      <OrderDetailField
        icon={CircleCheck}
        label="Status"
        value={<StatusBadge status={deposit.status} />}
      />
    </dl>
  );
}

type OrderAction = {
  key: string;
  icon: React.ComponentType<{className?: string}>;
  label: string;
  onClick: () => void | Promise<void>;
  destructive?: boolean;
  confirmationDescription?: string;
  confirmationTitle?: string;
  primary?: boolean;
  disabled?: boolean;
};

type OrderActionButtonProps = {
  action: OrderAction;
  isUpdating: boolean;
  primary?: boolean;
  renderTrigger?: (button: React.ReactElement) => React.ReactNode;
};

function OrderActionButton({
  action,
  isUpdating,
  primary = false,
  renderTrigger,
}: OrderActionButtonProps) {
  const needsConfirmation = primary || action.destructive || Boolean(action.confirmationDescription);
  const button = (
    <Button
      type="button"
      size={primary ? "lg" : "default"}
      variant={
        action.destructive
          ? "destructive"
          : action.primary || primary
            ? "default"
            : "outline"
      }
      className={cn(primary && "h-11 gap-2 px-5")}
      disabled={isUpdating || action.disabled}
      onClick={needsConfirmation || renderTrigger ? undefined : action.onClick}
    >
      <action.icon className="size-4" />
      {action.label}
    </Button>
  );

  if (renderTrigger) return renderTrigger(button);
  if (!needsConfirmation) return button;

  return (
    <AlertDialogComponent
      action={action.onClick}
      isLoading={isUpdating}
      title={action.confirmationTitle ?? (action.confirmationDescription ? "Confirm receipt of the cash reservation fee?" : action.destructive ? "Cancel this order?" : `${action.label}?`)}
      description={
        action.confirmationDescription ?? (action.destructive
            ? "This order will be marked as cancelled."
            : `Continue with “${action.label}” for this order.`)
      }
      actionLabel={action.label}
    >
      {button}
    </AlertDialogComponent>
  );
}

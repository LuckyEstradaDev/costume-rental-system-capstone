import {
  Check,
  CreditCard,
  LockKeyhole,
  PackageCheck,
  RotateCcw,
  ShoppingBag,
  Store,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import {formatReadableDateTime} from "@/lib/formatters";
import {cn} from "@/lib/utils";

type OrderProgressStatus =
  | "pending"
  | "reserved"
  | "ready"
  | "active"
  | "overdue"
  | "returned"
  | "received"
  | "exchanged"
  | "cancelled";

type ProgressStep = {
  key: string;
  label: string;
  icon: LucideIcon;
};

type MilestoneDate = string | Date | null;

export function getOrderProgressDates(order: {
  createdAt?: MilestoneDate;
  readyAt?: MilestoneDate;
  receivedAt?: MilestoneDate;
  cancelledAt?: MilestoneDate;
  pickupTime?: MilestoneDate;
  returnTime?: MilestoneDate;
  securityDeposit?: {dateSurrendered?: MilestoneDate; createdAt?: MilestoneDate};
  payment?: {
    paidAt?: MilestoneDate;
    refundedAt?: MilestoneDate;
    reservation?: {paidAt?: MilestoneDate};
  } | null;
  exchanges?: {status: string; reviewedAt?: string}[];
}) {
  const lastExchange = order.exchanges
    ?.flatMap((entry) =>
      entry.status === "exchanged" && entry.reviewedAt && Number.isFinite(Date.parse(entry.reviewedAt))
        ? [entry.reviewedAt]
        : [],
    )
    .sort((left, right) => Date.parse(right) - Date.parse(left))[0];

  return {
    placed: order.createdAt,
    reserved: order.payment?.reservation?.paidAt,
    ready: order.readyAt,
    deposit: order.securityDeposit?.dateSurrendered ?? order.securityDeposit?.createdAt,
    paid: order.payment?.paidAt,
    "picked-up": order.pickupTime ?? order.receivedAt,
    returned: order.returnTime,
    cancelled: order.cancelledAt,
    refunded: order.payment?.refundedAt,
    exchanged: lastExchange,
  };
}

const milestoneDateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Manila",
});
const milestoneTimeFormat = new Intl.DateTimeFormat("en-US", {
  hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Manila",
});

type OrderProgressProps = {
  type: "purchase" | "rent";
  status: OrderProgressStatus;
  paymentMethod?: string | null;
  isPaymentPaid: boolean;
  isPaymentRefunded?: boolean;
  cancelledAt?: string | Date | null;
  dates?: Record<string, MilestoneDate | undefined>;
  cancelledFrom?: string | null;
  hasSecurityDeposit?: boolean;
  isReservationRequested?: boolean;
  isReservationConfirmed: boolean;
  compact?: boolean;
  nowrap?: boolean;
  className?: string;
};

export function OrderProgress({
  type,
  status,
  paymentMethod,
  isPaymentPaid,
  isPaymentRefunded = false,
  cancelledAt,
  dates,
  cancelledFrom,
  hasSecurityDeposit = false,
  isReservationRequested = false,
  isReservationConfirmed,
  compact = false,
  nowrap = false,
  className,
}: OrderProgressProps) {
  const isRent = type === "rent";
  const isCash = paymentMethod === "cash";
  const isCancelled = status === "cancelled";
  const showReservedStep =
    isReservationRequested ||
    status === "reserved" ||
    cancelledFrom === "reserved";
  const readyLabel = isRent ? "Ready for fitting" : "Ready";
  const heldLabel = isRent ? "Active" : "Received";

  const reservedStep: ProgressStep = {
    key: "reserved",
    label: "Reserved",
    icon: LockKeyhole,
  };

  const baseSteps: ProgressStep[] = isRent
    ? [
        {key: "placed", label: "Placed", icon: ShoppingBag},
        ...(showReservedStep ? [reservedStep] : []),
        {key: "ready", label: readyLabel, icon: Store},
        {key: "deposit", label: "Deposit", icon: LockKeyhole},
        {key: "paid", label: "Paid", icon: CreditCard},
        {key: "picked-up", label: heldLabel, icon: PackageCheck},
        {key: "returned", label: "Returned", icon: RotateCcw},
      ]
    : isCash
      ? [
          {key: "placed", label: "Placed", icon: ShoppingBag},
          ...(showReservedStep ? [reservedStep] : []),
          {key: "ready", label: readyLabel, icon: Store},
          {key: "paid", label: "Paid", icon: CreditCard},
          {key: "picked-up", label: heldLabel, icon: PackageCheck},
        ]
      : [
          {key: "placed", label: "Placed", icon: ShoppingBag},
          ...(showReservedStep ? [reservedStep] : []),
          {key: "paid", label: "Paid", icon: CreditCard},
          {key: "ready", label: readyLabel, icon: Store},
          {key: "picked-up", label: heldLabel, icon: PackageCheck},
        ];

  if (status === "exchanged") baseSteps.push({key: "exchanged", label: "Exchanged", icon: RotateCcw});

  const stepIndex = (key: string) =>
    baseSteps.findIndex((step) => step.key === key);
  const cancelledOn = cancelledAt ? formatReadableDateTime(cancelledAt) : null;
  const isAwaitingReservation = isReservationRequested && !isReservationConfirmed;

  const stoppedStepKey = (() => {
    if (
      isAwaitingReservation &&
      (!cancelledFrom || cancelledFrom === "pending" || cancelledFrom === "reserved")
    ) {
      return "placed";
    }

    switch (cancelledFrom) {
      case "reserved":
        return "reserved";
      case "ready":
        return isRent && hasSecurityDeposit
          ? isPaymentPaid
            ? "paid"
            : "deposit"
          : "ready";
      case "active":
      case "overdue":
      case "received":
      case "exchanged":
        return "picked-up";
      case "returned":
        return "returned";
      case "paid":
        return "paid";
      default:
        if (showReservedStep) {
          return "reserved";
        }

        if (hasSecurityDeposit) {
          return "deposit";
        }

        if (isPaymentPaid) {
          return "paid";
        }

        return "placed";
    }
  })();

  const matchedStoppedIndex = stepIndex(stoppedStepKey);
  const inferredStoppedIndex =
    matchedStoppedIndex >= 0 ? matchedStoppedIndex : stepIndex("placed");
  const lastRecordedIndex = baseSteps.findLastIndex((step) => Boolean(dates?.[step.key]));
  const stoppedIndex = Math.max(inferredStoppedIndex, lastRecordedIndex);

  const steps = isCancelled
    ? [
        ...baseSteps.slice(0, stoppedIndex + 1),
        {key: "cancelled", label: "Cancelled", icon: XCircle},
        ...(isPaymentRefunded
          ? [{key: "refunded", label: "Refunded", icon: RotateCcw}]
          : baseSteps.slice(stoppedIndex + 1)),
      ]
    : baseSteps;

  const activeIndex = (() => {
    if (isCancelled) {
      return stoppedIndex;
    }

    if (isAwaitingReservation && (status === "pending" || status === "reserved")) {
      return stepIndex("reserved");
    }

    if (status === "reserved") {
      const reservedIndex = stepIndex("reserved");
      return reservedIndex >= 0
        ? Math.min(reservedIndex + 1, baseSteps.length)
        : 0;
    }

    if (status === "pending" && showReservedStep) {
      return stepIndex("reserved");
    }

    if (status === "pending") {
      return stepIndex(isRent || isCash ? "ready" : "paid");
    }

    if (status === "ready") {
      if (isRent && !hasSecurityDeposit) {
        return stepIndex("deposit");
      }

      if (!isPaymentPaid) {
        return stepIndex("paid");
      }

      return stepIndex("picked-up");
    }

    if (status === "active" || status === "overdue") {
      return isRent ? stepIndex("returned") : baseSteps.length;
    }

    return baseSteps.length;
  })();

  return (
    <div
      className={cn(
        "w-full",
        nowrap &&
          "overflow-x-auto rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        nowrap && (dates ? "pb-21" : "pb-10"),
        className,
      )}
      aria-label="Order progress"
      tabIndex={nowrap ? 0 : undefined}
    >
      <div
        className={cn(
          "flex items-start justify-center",
          nowrap ? "w-max min-w-full flex-nowrap" : "flex-wrap",
          nowrap && (compact ? "px-7" : "px-9"),
        )}
      >
        {steps.map((step, index) => {
          const isCancelledStep = isCancelled && step.key === "cancelled";
          const isCompleted =
            step.key === "refunded" ||
            (isPaymentRefunded && step.key === "paid") ||
            (!(isAwaitingReservation && step.key === "reserved") &&
              (isCancelled ? index <= stoppedIndex : index < activeIndex));
          const isActive = !isCancelled && index === activeIndex;
          const StepIcon = step.icon;
          const recordedAt = dates?.[step.key];
          const milestone = recordedAt ? new Date(recordedAt) : null;

          return (
            <div
              key={step.key}
              className={cn(
                "flex items-start",
                nowrap ? "shrink-0" : "min-w-0",
              )}
            >
              <div
                className={cn(
                  "flex flex-col items-center",
                  nowrap
                    ? compact
                      ? "relative w-7 shrink-0"
                      : "relative w-9 shrink-0"
                    : "min-w-0 gap-1.5",
                )}
              >
                <div
                  className={cn(
                    "grid shrink-0 place-items-center rounded-full border-2 transition-colors",
                    compact ? "size-7" : "size-9",
                    isCompleted &&
                      "border-emerald-500 bg-emerald-500 text-white",
                    isCancelledStep &&
                      "border-destructive bg-destructive text-white",
                    isActive &&
                      "border-primary bg-primary text-primary-foreground",
                    !isCompleted &&
                      !isCancelledStep &&
                      !isActive &&
                      "border-border bg-background text-muted-foreground",
                  )}
                >
                  {isCompleted ? (
                    <Check className={cn(compact ? "size-3.5" : "size-4")} />
                  ) : isCancelledStep ? (
                    <XCircle className={cn(compact ? "size-3.5" : "size-4")} />
                  ) : (
                    <StepIcon className={cn(compact ? "size-3.5" : "size-4")} />
                  )}
                </div>
                <span
                  className={cn(
                    "text-center font-medium leading-tight",
                    nowrap
                      ? compact
                        ? "absolute top-full mt-1.5 w-20 text-[10px]"
                        : "absolute top-full mt-1.5 w-[6.5rem] text-[11px]"
                      : compact
                        ? "max-w-[5rem] text-[10px]"
                        : "max-w-[6.5rem] text-[11px]",
                    isActive && "text-foreground",
                    isCompleted && "text-emerald-600",
                    isCancelledStep && "font-semibold text-destructive",
                    !isCompleted &&
                      !isCancelledStep &&
                      !isActive &&
                      "text-muted-foreground",
                  )}
                >
                  {step.label}
                  {milestone && Number.isFinite(milestone.getTime()) ? (
                    <time dateTime={milestone.toISOString()} className="mt-1 block whitespace-nowrap text-xs leading-tight text-foreground/70">
                      <span className="block">{milestoneDateFormat.format(milestone)}</span>
                      <span className="block">{milestoneTimeFormat.format(milestone)}</span>
                    </time>
                  ) : dates ? (
                    <span className="mt-1 block text-xs leading-tight text-foreground/70">
                      {isCompleted || isCancelledStep ? "Date not recorded" : isCancelled ? "Not reached" : "Pending"}
                    </span>
                  ) : null}
                </span>
              </div>
              {index < steps.length - 1 && (
                <div
                  aria-hidden="true"
                  className={cn(
                    "h-0.5 shrink-0",
                    nowrap ? (compact ? "mt-[13px]" : "mt-[17px]") : "mt-3.5",
                    nowrap
                      ? compact
                        ? "w-16"
                        : "w-20"
                      : compact
                        ? "w-6 sm:w-10"
                        : "w-8 sm:w-20",
                    isCancelled
                      ? index <= stoppedIndex || (isCancelledStep && isPaymentRefunded)
                        ? "bg-emerald-500"
                        : "bg-border"
                      : index < activeIndex
                        ? "bg-emerald-500"
                        : "bg-border",
                  )}
                />
              )}
            </div>
          );
        })}
      </div>
      {isCancelled && cancelledOn && (
        <p className="mt-10 text-center text-xs text-muted-foreground">
          Cancelled on {cancelledOn}
        </p>
      )}
    </div>
  );
}

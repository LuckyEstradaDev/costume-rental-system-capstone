"use client";

import {useCallback, useMemo, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {normalizeReference} from "@/lib/reference-path";
import {useAuth} from "@/features/auth/hooks/useAuth";
import {
  getAllActiveRentsService,
  getAllOrdersService,
  getAllPaymentsService,
  getUserCountService,
  getOwnerDashboardService,
  type DashboardOrder,
  type DashboardRent,
  type PaymentItem,
} from "../services/services";
import {
  applyFilters,
  countSeries,
  paymentDate,
  revenueSeries,
  revenueEvents,
  revenueTotals,
  splitPaidPayments,
  userSeries,
  type SeriesPoint,
} from "../utils/applyFilters";
import {
  addDays,
  parseDateInputValue,
  previousWindow,
  isWithinRange,
  resolveGranularity,
  resolveWindow,
  startOfDay,
} from "../utils/dateRange";
import type {
  DashboardControls,
  DateRange,
  WindowPresetId,
} from "../types/filters";

export interface Delta {
  current: number;
  previous: number;
  /** `null` when there is no comparable prior period. */
  percent: number | null;
}

const buildDelta = (current: number, previous: number | null): Delta => {
  if (previous === null) {
    return {current, previous: 0, percent: null};
  }
  if (previous === 0) {
    // Growth from zero is unbounded; report it as an increase without a %.
    return {current, previous, percent: current === 0 ? 0 : null};
  }
  return {
    current,
    previous,
    percent: ((current - previous) / Math.abs(previous)) * 100,
  };
};


const DEFAULT_PRESET: WindowPresetId = "30d";

const initialControls = (): DashboardControls => {
  const today = new Date();
  return {
    presetId: DEFAULT_PRESET,
    customFrom: addDays(startOfDay(today), -29),
    customTo: today,
    granularity: "day",
  };
};

/**
 * Single source of truth for the dashboard's date window and everything derived
 * from it. Deliberately no `useEffect`-driven derived state: the window, the
 * filtered rows, the bucket series and the previous-period comparison are all
 * plain memos, so every widget always agrees on what "now" means.
 */
export function useDashboardFilters() {
  const [controls, setControls] = useState<DashboardControls>(initialControls);

  const {user} = useAuth();
  const isOwner = user?.role === "owner";
  const ownerQuery = useQuery({
    queryKey: ["owner-dashboard", user?._id],
    queryFn: getOwnerDashboardService,
    enabled: isOwner,
  });

  // --- queries ------------------------------------------------------------
  const rentsQuery = useQuery({
    queryKey: ["dashboard-rents"],
    queryFn: getAllActiveRentsService,
    enabled: user?.role === "admin",
  });
  const ordersQuery = useQuery({
    queryKey: ["dashboard-orders"],
    queryFn: getAllOrdersService,
    enabled: user?.role === "admin",
  });
  const usersQuery = useQuery({
    queryKey: ["dashboard-users"],
    queryFn: getUserCountService,
    enabled: user?.role === "admin",
  });
  const paymentsQuery = useQuery({
    queryKey: ["payments"],
    queryFn: getAllPaymentsService,
    enabled: user?.role === "admin",
  });

  // Stable empty identities, otherwise `?? []` hands every memo a brand new
  // array on each render and nothing downstream can cache.
  const EMPTY_ORDERS = useMemo<DashboardOrder[]>(() => [], []);
  const EMPTY_RENTS = useMemo<DashboardRent[]>(() => [], []);
  const EMPTY_PAYMENTS = useMemo<PaymentItem[]>(() => [], []);
  const EMPTY_AGGREGATE = useMemo<{date: string; count: number}[]>(() => [], []);

  const rents = (isOwner ? ownerQuery.data?.rents : rentsQuery.data?.allRents) ?? EMPTY_RENTS;
  const orders = (isOwner ? ownerQuery.data?.orders : ordersQuery.data?.allOrders) ?? EMPTY_ORDERS;
  const payments = (isOwner ? ownerQuery.data?.payments : paymentsQuery.data) ?? EMPTY_PAYMENTS;
  const transactionReferences = useMemo(() => {
    const references = new Map<string, string>();
    for (const transaction of [...orders, ...rents]) {
      const reference = normalizeReference(transaction.referenceID);
      if (reference) references.set(String(transaction._id), reference);
    }
    return references;
  }, [orders, rents]);
  const getPaymentReference = useCallback(
    (payment: PaymentItem) => transactionReferences.get(String(payment.orderID))
      ?? (normalizeReference(payment.orderReferenceID) || undefined),
    [transactionReferences],
  );
  const events = useMemo(
    () => revenueEvents(payments, orders, getPaymentReference),
    [payments, orders, getPaymentReference],
  );
  const userCounts = isOwner ? ownerQuery.data?.users : usersQuery.data?.data;
  const userAggregate = userCounts?.aggregate ?? EMPTY_AGGREGATE;
  const totalCustomers = userCounts?.count ?? 0;

  const isLoading = isOwner ? ownerQuery.isLoading :
    rentsQuery.isLoading ||
    ordersQuery.isLoading ||
    usersQuery.isLoading ||
    paymentsQuery.isLoading;

  // --- window -------------------------------------------------------------
  const dataBounds = useMemo(() => {
    let earliest: Date | null = null;
    let latest: Date | null = null;

    const consider = (value: Date | null | undefined) => {
      if (!value || Number.isNaN(value.getTime())) return;
      if (!earliest || value < earliest) earliest = value;
      if (!latest || value > latest) latest = value;
    };

    for (const event of events) consider(event.date);
    for (const payment of payments) consider(paymentDate(payment));
    for (const order of orders) consider(new Date(order.createdAt ?? 0));
    for (const rent of rents) consider(new Date(rent.createdAt ?? 0));

    return {earliest, latest};
  }, [payments, orders, rents, events]);

  const range: DateRange = useMemo(
    () =>
      resolveWindow(
        controls.presetId,
        controls.customFrom,
        controls.customTo,
        dataBounds,
      ),
    [controls.presetId, controls.customFrom, controls.customTo, dataBounds],
  );

  // --- filtering ----------------------------------------------------------
  const current = useMemo(
    () => applyFilters({payments, orders, rents, range}),
    [payments, orders, rents, range],
  );

  const priorRange = useMemo(() => previousWindow(range), [range]);
  const previous = useMemo(
    () => (priorRange ? applyFilters({payments, orders, rents, range: priorRange}) : null),
    [payments, orders, rents, priorRange],
  );

  // Revenue is paid-only, so transaction totals are derived from the same
  // settled payments rather than from the order/rent records. That keeps the
  // counts reconciled with the revenue figure on one `paidAt` basis.
  const orderIds = useMemo(
    () => new Set(orders.map((order) => String(order._id))),
    [orders],
  );
  const rentIds = useMemo(
    () => new Set(rents.map((rent) => String(rent._id))),
    [rents],
  );
  const collected = useMemo(
    () => splitPaidPayments(current.payments, orderIds, rentIds),
    [current.payments, orderIds, rentIds],
  );
  const previousCollected = useMemo(
    () =>
      previous
        ? splitPaidPayments(previous.payments, orderIds, rentIds)
        : null,
    [previous, orderIds, rentIds],
  );

  // --- series -------------------------------------------------------------
  // A wider window can make the chosen bucket size unreadable, so the rendered
  // granularity is derived rather than read straight off the control state.
  const granularity = useMemo(
    () => resolveGranularity(range, controls.granularity),
    [range, controls.granularity],
  );

  const revenueNet = useMemo(
    () => revenueSeries(events, range, granularity),
    [events, range, granularity],
  );
  const ordersSeries = useMemo(
    () => countSeries(collected.orders, range, granularity, getPaymentReference),
    [collected.orders, range, granularity, getPaymentReference],
  );
  const rentsSeries = useMemo(
    () => countSeries(collected.rents, range, granularity, getPaymentReference),
    [collected.rents, range, granularity, getPaymentReference],
  );
  const usersSeries: SeriesPoint[] = useMemo(
    () => userSeries(userAggregate, range, granularity),
    [userAggregate, range, granularity],
  );

  // New customers follow the window only: the backend only exposes a
  // pre-aggregated daily count, so there is nothing to slice any further.
  const previousNewCustomers = useMemo(
    () =>
      priorRange
        ? userSeries(userAggregate, priorRange, "day").reduce(
            (total, point) => total + point.value,
            0,
          )
        : null,
    [userAggregate, priorRange],
  );

  // --- windowed measures --------------------------------------------------
  // The headline, chart and comparison use the same dated cash movements.
  const totals = useMemo(() => revenueTotals(events, range), [events, range]);
  const netRevenue = totals.net;
  const newCustomers = usersSeries.reduce(
    (total, point) => total + point.value,
    0,
  );

  const deltas = useMemo(
    () => ({
      netRevenue: buildDelta(
        netRevenue,
        priorRange ? revenueTotals(events, priorRange).net : null,
      ),
      orders: buildDelta(
        collected.orders.length,
        previousCollected?.orders.length ?? null,
      ),
      rents: buildDelta(
        collected.rents.length,
        previousCollected?.rents.length ?? null,
      ),
      newCustomers: buildDelta(newCustomers, previousNewCustomers),
    }),
    [
      netRevenue,
      collected.orders.length,
      collected.rents.length,
      priorRange, events,
      previousCollected,
      newCustomers,
      previousNewCustomers,
    ],
  );

  // --- current state ------------------------------------------------------
  // Not windowed: "how many rentals are out right now" is not a windowed
  // measure, and `/api/outfits/stats` has no time dimension at all.
  const currentState = useMemo(
    () => ({
      activeRentals: rents.filter((rent) => rent.status === "active").length,
      overdueRentals: rents.filter((rent) => rent.status === "overdue").length,
      pendingOrders: orders.filter((order) => order.status === "pending").length,
      totalCustomers,
    }),
    [rents, orders, totalCustomers],
  );

  // --- mutations ----------------------------------------------------------
  const setPreset = useCallback((presetId: WindowPresetId) => {
    setControls((prev) => ({...prev, presetId}));
  }, []);

  const setGranularity = useCallback((granularity: DashboardControls["granularity"]) => {
    setControls((prev) => ({...prev, granularity}));
  }, []);

  // Typing a date immediately adopts a custom range, so the panel needs no
  // separate "apply" step.
  const setCustomFromValue = useCallback((value: string, fallback: Date) => {
    setControls((prev) => ({
      ...prev,
      presetId: "custom",
      customFrom: parseDateInputValue(value, fallback),
    }));
  }, []);

  const setCustomToValue = useCallback((value: string, fallback: Date) => {
    setControls((prev) => ({
      ...prev,
      presetId: "custom",
      customTo: parseDateInputValue(value, fallback),
    }));
  }, []);

  const resetAll = useCallback(() => setControls(initialControls()), []);

  return {
    controls,
    range,
    priorRange,
    /** Bucket size actually rendered, after any fallback. */
    granularity,
    isLoading,
    /** Rows left after the window is applied. */
    filtered: current,
    series: {
      revenueNet,
      orders: ordersSeries,
      rents: rentsSeries,
      users: usersSeries,
    },
    getPaymentReference,
    metrics: {
      incompleteRefunds: payments.filter(p => p.status === "refunded" && (!p.refundedAt || isWithinRange(p.refundedAt, range)) &&
        (!p.refundedAt || (p.refundedAmount == null && !(p.reservation?.paidAt && p.reservation.status === "refunded")))).length,
      grossRevenue: totals.gross, refunds: totals.refunds, exchangeReturns: totals.exchangeReturns,
      netRevenue,
      ordersCount: collected.orders.length,
      rentsCount: collected.rents.length,
      paymentsCount: current.payments.length,
      newCustomers,
    },
    deltas,
    currentState,
    isDefault: controls.presetId === DEFAULT_PRESET,
    actions: {
      setPreset,
      setGranularity,
      setCustomFromValue,
      setCustomToValue,
      resetAll,
    },
  };
}

export type DashboardFiltersController = ReturnType<typeof useDashboardFilters>;

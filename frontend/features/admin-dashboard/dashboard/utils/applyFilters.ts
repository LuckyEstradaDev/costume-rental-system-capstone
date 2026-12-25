import type {DashboardOrder, DashboardRent, PaymentItem} from "../services/services";
import {buildBuckets, isWithinRange, startOfBucket} from "./dateRange";
import type {DateRange, Granularity} from "../types/filters";

type AnyTransaction = DashboardOrder | DashboardRent;

export interface FilterInput {
  payments: PaymentItem[];
  orders: DashboardOrder[];
  rents: DashboardRent[];
  range: DateRange;
}

export interface FilteredData {
  payments: PaymentItem[];
  orders: DashboardOrder[];
  rents: DashboardRent[];
}

export interface SeriesPoint {
  label: string;
  value: number;
}

/**
 * Revenue is attributed to the moment money actually moved. `paidAt` is set
 * when a payment settles, so it is preferred over the row's creation time.
 */
export const paymentDate = (payment: PaymentItem): Date | null => {
  const value = payment.paidAt ?? payment.createdAt;
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const transactionDate = (transaction: AnyTransaction): Date | null => {
  if (!transaction.createdAt) return null;
  const date = new Date(transaction.createdAt);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** Narrow every collection to the selected window. */
export const applyFilters = (input: FilterInput): FilteredData => ({
  payments: input.payments.filter((payment) =>
    isWithinRange(paymentDate(payment), input.range),
  ),
  orders: input.orders.filter((order) =>
    isWithinRange(transactionDate(order), input.range),
  ),
  rents: input.rents.filter((rent) =>
    isWithinRange(transactionDate(rent), input.range),
  ),
});

/** Allocate a dense, gap-filled value array aligned to `range`'s buckets. */
const allocateBuckets = (range: DateRange, granularity: Granularity) => {
  const buckets = buildBuckets(range, granularity);
  const index = new Map<number, number>(
    buckets.map((bucket, i) => [bucket.start.getTime(), i]),
  );
  return {
    buckets,
    index,
    values: new Array<number>(buckets.length).fill(0) as number[],
  };
};

const toSeries = (
  buckets: {label: string}[],
  values: number[],
): SeriesPoint[] => buckets.map((bucket, i) => ({label: bucket.label, value: values[i]}));

export interface ReferenceSeriesPoint extends SeriesPoint {
  references: string[];
}

type PaymentReference = (payment: PaymentItem) => string | undefined;

export type RevenueEvent = {
  date: Date;
  cents: number;
  kind: "receipt" | "refund" | "exchangeReturn";
  reference?: string;
};

export function revenueEvents(
  payments: PaymentItem[],
  orders: DashboardOrder[],
  getReference: PaymentReference,
) {
  const events: RevenueEvent[] = [];
  function record(at: string | undefined, cents: number, kind: RevenueEvent["kind"], reference?: string) {
    if (at && Number.isSafeInteger(cents) && cents > 0 && Number.isFinite(Date.parse(at))) {
      events.push({date: new Date(at), cents, kind, reference});
    }
  }
  for (const payment of payments) {
    const total = Math.round(Number(payment.totalAmount) * 100);
    const reservation = payment.reservation;
    const fee = reservation?.paidAt
      ? reservation.amount == null ? Math.round(total / 2) : Math.round(reservation.amount * 100)
      : 0;
    const reference = getReference(payment);
    record(reservation?.paidAt, fee, "receipt", reference);
    if (payment.paidAt || payment.status === "paid") {
      record(payment.paidAt ?? payment.createdAt, total - fee, "receipt", reference);
    }
    if (payment.status === "refunded") {
      const refunded = payment.refundedAmount !== undefined ? Math.round(payment.refundedAmount * 100)
        : reservation?.status === "refunded" ? fee : 0;
      record(payment.refundedAt, refunded, "refund", reference);
    }
  }
  for (const {date, cents, reference} of exchangeSettlements(orders)) {
    events.push({date, cents: Math.abs(cents), kind: cents < 0 ? "exchangeReturn" : "receipt", reference});
  }
  return events;
}

export function revenueTotals(events: RevenueEvent[], range: DateRange) {
  let receipts = 0, refunds = 0, exchangeReturns = 0;
  for (const event of events) {
    if (!isWithinRange(event.date, range)) continue;
    if (event.kind === "receipt") receipts += event.cents;
    else if (event.kind === "refund") refunds += event.cents;
    else exchangeReturns += event.cents;
  }
  return {gross: receipts / 100, refunds: refunds / 100, exchangeReturns: exchangeReturns / 100,
    net: (receipts - refunds - exchangeReturns) / 100};
}

export function exchangeSettlements(orders: DashboardOrder[]) {
  return orders.flatMap(order => (order.exchanges ?? []).flatMap(entry =>
    entry.status === "exchanged" && entry.reviewedAt && typeof entry.settlementCents === "number"
      ? [{date: new Date(entry.reviewedAt), cents: entry.settlementCents, reference: order.referenceID}] : []));
}

export function revenueSeries(events: RevenueEvent[], range: DateRange, granularity: Granularity): ReferenceSeriesPoint[] {
  const {buckets, index, values} = allocateBuckets(range, granularity);
  const references = buckets.map(() => new Set<string>());
  for (const event of events) {
    if (!isWithinRange(event.date, range)) continue;
    const position = index.get(startOfBucket(event.date, granularity).getTime());
    if (position === undefined) continue;
    values[position] += event.kind === "receipt" ? event.cents : -event.cents;
    if (event.cents !== 0 && event.reference) references[position].add(event.reference);
  }
  return buckets.map(({label}, i) => ({label, value: values[i] / 100, references: [...references[i]]}));
}

export interface PaidPayments {
  orders: PaymentItem[];
  rents: PaymentItem[];
}

/**
 * Partition settled payments into purchases and rentals by the transaction
 * they point at. Counting these instead of the order/rent records keeps the
 * transaction totals on the same `paidAt` basis as revenue.
 */
export const splitPaidPayments = (
  payments: PaymentItem[],
  orderIds: Set<string>,
  rentIds: Set<string>,
): PaidPayments => {
  const orders: PaymentItem[] = [];
  const rents: PaymentItem[] = [];

  for (const payment of payments) {
    if (payment.status !== "paid" || payment.kind === "late-fee" || payment.kind === "damage-purchase") continue;

    const id = payment.orderID ? String(payment.orderID) : "";
    if (orderIds.has(id)) {
      orders.push(payment);
    } else if (rentIds.has(id)) {
      rents.push(payment);
    }
  }

  return {orders, rents};
};

/** Count settled payments per bucket and keep their transaction references. */
export const countSeries = (
  payments: PaymentItem[],
  range: DateRange,
  granularity: Granularity,
  getReference: PaymentReference,
): ReferenceSeriesPoint[] => {
  const {buckets, index, values} = allocateBuckets(range, granularity);
  const references = buckets.map(() => new Set<string>());
  for (const payment of payments) {
    const date = paymentDate(payment);
    if (!date) continue;
    const position = index.get(startOfBucket(date, granularity).getTime());
    if (position === undefined) continue;
    values[position] += 1;
    const reference = getReference(payment);
    if (reference) references[position].add(reference);
  }

  return buckets.map(({label}, i) => ({label, value: values[i], references: [...references[i]]}));
};

/**
 * Parse the backend's aggregate key (`%Y-%m-%d`, produced in UTC) as an instant.
 *
 * Caveat, and it is a real one: the aggregate has already discarded the
 * time-of-day, so an exact local-day attribution is not recoverable. Each UTC
 * day is treated as UTC midnight and then bucketed locally. For UTC+8 (PHL)
 * that lands on the same local day, so this is exact for your deployment; the
 * worst case anywhere else is a one-day shift for signups made near midnight.
 */
export const parseAggregateDate = (value: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  const parsed = new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day)),
  );
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * New-signups per bucket, re-aggregated from the backend's UTC daily series so
 * it shares the exact same local bucket sequence as every other chart.
 */
export const userSeries = (
  aggregate: {date: string; count: number}[],
  range: DateRange,
  granularity: Granularity,
): SeriesPoint[] => {
  const {buckets, index, values} = allocateBuckets(range, granularity);

  for (const entry of aggregate) {
    const date = parseAggregateDate(entry.date);
    if (!date) continue;
    const position = index.get(startOfBucket(date, granularity).getTime());
    if (position === undefined) continue;
    values[position] += Number(entry.count) || 0;
  }

  return toSeries(buckets, values);
};

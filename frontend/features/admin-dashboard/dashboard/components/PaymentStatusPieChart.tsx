"use client";

import {ChartPie as EmptyIcon} from "lucide-react";
import {EmptyState} from "@/components/ui/empty-state";
import {useMemo} from "react";
import {Chart as ChartJS, ArcElement, Tooltip, Legend} from "chart.js";
import {Pie} from "react-chartjs-2";
import {ChartReferenceTooltip} from "./ChartReferenceTooltip";
import {formatStatusLabel} from "@/lib/formatters";
import type {PaymentItem} from "../services/services";
import {
  FALLBACK_SERIES_COLORS,
  PAYMENT_STATUS_COLORS,
  SLICE_BORDER_COLOR,
} from "../utils/chartPalette";

ChartJS.register(ArcElement, Tooltip, Legend);

export default function PaymentStatusPieChart({
  payments,
  getPaymentReference,
}: {
  payments: PaymentItem[];
  getPaymentReference: (payment: PaymentItem) => string | undefined;
}) {
  const {data, references} = useMemo(() => {
    const groups = new Map<string, {count: number; references: Set<string>}>();
    for (const payment of payments) {
      const group = groups.get(payment.status) ?? {count: 0, references: new Set<string>()};
      group.count += 1;
      const reference = getPaymentReference(payment);
      if (reference) group.references.add(reference);
      groups.set(payment.status, group);
    }
    const entries = [...groups].sort((a, b) => b[1].count - a[1].count);

    const data = {
      labels: entries.map(([status]) => formatStatusLabel(status === "refunded" ? "reversed" : status)),
      datasets: [
        {
          data: entries.map(([, group]) => group.count),
          backgroundColor: entries.map(
            ([status], i) =>
              PAYMENT_STATUS_COLORS[status] ??
              FALLBACK_SERIES_COLORS[i % FALLBACK_SERIES_COLORS.length],
          ),
          borderColor: SLICE_BORDER_COLOR,
          borderWidth: 2,
        },
      ],
    };
    return {data, references: [entries.map(([, group]) => [...group.references])]};
  }, [payments, getPaymentReference]);

  if (payments.length === 0) {
    return (
      <EmptyState icon={EmptyIcon} title="No payments in this selection" className="h-full min-h-40 py-6" />
    );
  }

  return (
    <ChartReferenceTooltip references={references}>
      {(tooltip) => <Pie
        data={data}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            tooltip,
            legend: {
              position: "top" as const,
              labels: {usePointStyle: true, pointStyle: "circle"},
            },
            title: {display: false},
          },
        }}
      />}
    </ChartReferenceTooltip>
  );
}

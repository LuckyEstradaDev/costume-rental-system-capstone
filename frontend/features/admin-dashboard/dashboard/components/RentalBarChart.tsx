"use client";

import {ChartColumn as EmptyIcon} from "lucide-react";
import {EmptyState} from "@/components/ui/empty-state";
import {useMemo} from "react";
import {Bar} from "react-chartjs-2";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ChartData,
} from "chart.js";
import {normalizeReference} from "@/lib/reference-path";
import {ChartReferenceTooltip} from "./ChartReferenceTooltip";
import type {ScriptableContext} from "chart.js";
import type {DashboardOrder, DashboardRent} from "../services/services";
import {
  AXIS_TICK_COLOR,
  CHART_COLORS,
  GRID_COLOR,
  withAlpha,
} from "../utils/chartPalette";

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
);

const TOP_N = 8;

const getBarRadius = ({chart}: ScriptableContext<"bar">) =>
  Number.parseFloat(getComputedStyle(chart.canvas).borderTopLeftRadius) || 0;

const barChartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  indexAxis: "y" as const,
  plugins: {
    legend: {display: false},
  },
  scales: {
    x: {
      beginAtZero: true,
      grid: {color: GRID_COLOR},
      ticks: {color: AXIS_TICK_COLOR, precision: 0, stepSize: 1},
    },
    y: {
      grid: {display: false},
      ticks: {color: AXIS_TICK_COLOR},
    },
  },
};

type OutfitTotal = {name: string; value: number; references: Set<string>};

function tallyOutfits(transactions: Array<DashboardOrder | DashboardRent>): OutfitTotal[] {
  const totals = new Map<string, OutfitTotal>();
  for (const transaction of transactions) {
    const reference = normalizeReference(transaction.referenceID);
    for (const item of transaction.items ?? []) {
      const outfit = totals.get(item.name) ?? {name: item.name, value: 0, references: new Set<string>()};
      outfit.value += item.quantity;
      if (item.quantity !== 0 && reference) outfit.references.add(reference);
      totals.set(item.name, outfit);
    }
  }

  const ranked = [...totals.values()].sort((a, b) => b.value - a.value);
  if (ranked.length <= TOP_N) return ranked;

  const other: OutfitTotal = {name: "Other", value: 0, references: new Set<string>()};
  for (const outfit of ranked.slice(TOP_N)) {
    other.value += outfit.value;
    for (const reference of outfit.references) other.references.add(reference);
  }
  return [...ranked.slice(0, TOP_N), other];
}

interface OutfitBarChartProps {
  transactions: Array<DashboardOrder | DashboardRent>;
  label: string;
  color: string;
  emptyLabel: string;
}

function OutfitBarChart({
  transactions,
  label,
  color,
  emptyLabel,
}: OutfitBarChartProps) {
  const {data, references, isEmpty} = useMemo(() => {
    const outfits = tallyOutfits(transactions);
    const data: ChartData<"bar"> = {
      labels: outfits.map((outfit) => outfit.name),
      datasets: [{
        label,
        data: outfits.map((outfit) => outfit.value),
        backgroundColor: color,
        borderRadius: getBarRadius,
      }],
    };
    return {data, references: [outfits.map((outfit) => [...outfit.references])], isEmpty: outfits.length === 0};
  }, [transactions, label, color]);

  if (isEmpty) {
    return (
      <EmptyState icon={EmptyIcon} title={emptyLabel} className="h-full min-h-40 py-6" />
    );
  }

  return (
    <ChartReferenceTooltip references={references}>
      {(tooltip) => <Bar
        className="rounded-lg"
        options={{...barChartOptions, plugins: {...barChartOptions.plugins, tooltip}}}
        data={data}
      />}
    </ChartReferenceTooltip>
  );
}

export function MostRentedOutfitChart({
  rents,
}: {
  rents: DashboardRent[];
}) {
  const completed = useMemo(
    () => rents.filter((rent) => rent.status === "returned"),
    [rents],
  );

  return (
    <OutfitBarChart
      transactions={completed}
      label="Most rented"
      color={withAlpha(CHART_COLORS.mostRented, 0.9)}
      emptyLabel="No completed rentals in this selection."
    />
  );
}

export function MostBoughtOutfitChart({orders}: {orders: DashboardOrder[]}) {
  return (
    <OutfitBarChart
      transactions={orders}
      label="Most bought"
      color={withAlpha(CHART_COLORS.mostBought, 0.9)}
      emptyLabel="No purchases in this selection."
    />
  );
}

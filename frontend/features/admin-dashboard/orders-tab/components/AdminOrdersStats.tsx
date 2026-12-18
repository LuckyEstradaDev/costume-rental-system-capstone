import {StatCard} from "@/components/ui/stat-card";
import {useEffect, useState} from "react";
import {
  CalendarCheck,
  Hourglass,
  Repeat,
  WarningCircle,
} from "@/components/ui/stat-icons";
import type {AdminOrderItem} from "../types/IAdminOrder";

type AdminOrdersStatsProps = {
  orders: AdminOrderItem[];
  isLoading?: boolean;
};

export function AdminOrdersStats({orders, isLoading}: AdminOrdersStatsProps) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const reservedCount = orders.filter((order) => order.status === "reserved").length;
  const overdueCount = orders.filter(
    (order) => order.type === "rent" && (
      order.status === "overdue" ||
      (order.status === "active" && order.duedate && Date.parse(order.duedate) < now)
    ),
  ).length;
  const exchangeRequestCount = orders
    .filter((order) => order.type === "purchase")
    .flatMap((order) => order.exchanges ?? [])
    .filter((exchange) => exchange.status === "requested" || exchange.status === "held").length;
  const pendingCount = orders.filter(
    (order) => order.status === "pending",
  ).length;

  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 md:grid-cols-4">
      <StatCard
        label="Reserved Orders"
        value={reservedCount}
        context="Currently reserved rentals and purchases"
        icon={<CalendarCheck />}
        isLoading={isLoading}
      />
      <StatCard
        label="Overdue Rentals"
        value={overdueCount}
        context="Past their return deadline"
        icon={<WarningCircle />}
        isLoading={isLoading}
      />
      <StatCard
        label="Exchange Requests"
        value={exchangeRequestCount}
        context="Awaiting resolution"
        icon={<Repeat />}
        isLoading={isLoading}
      />
      <StatCard
        label="Pending"
        value={pendingCount}
        context="Waiting to be processed"
        icon={<Hourglass />}
        isLoading={isLoading}
      />
    </div>
  );
}

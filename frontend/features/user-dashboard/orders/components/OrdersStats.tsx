"use client";

import {motion} from "framer-motion";
import {useEffect, useState} from "react";
import {StatCard} from "@/components/ui/stat-card";
import {Clock, Ticket, WarningCircle} from "@/components/ui/stat-icons";
import {staggerContainer, staggerItem} from "@/components/motion";
import {IRent} from "../../rent/types/IRent";
import {IOrder} from "../../buy/types/IOrder";

type OrdersStatsProps = {
  items: (IOrder | IRent)[];
  isLoading?: boolean;
};

export function OrdersStats({items, isLoading}: OrdersStatsProps) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  let overdueCount = 0;
  let activeRentalCount = 0;
  for (const item of items) {
    if (item.type !== "rent") continue;
    const pastDue = item.duedate != null && new Date(item.duedate).getTime() < now;
    if (item.status === "overdue" || (item.status === "active" && pastDue)) {
      overdueCount++;
    } else if (item.status === "active") {
      activeRentalCount++;
    }
  }
  const pendingPaymentCount = items.filter(
    (item) => item.status !== "cancelled" &&
      (item.payment?.status === "pending" || (!item.payment && item.status === "pending")),
  ).length;

  return (
    <motion.div
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-4"
    >
      <motion.div variants={staggerItem}>
        <StatCard
          label="Overdue"
          value={overdueCount}
          icon={<WarningCircle />}
          isLoading={isLoading}
        />
      </motion.div>
      <motion.div variants={staggerItem}>
        <StatCard
          label="Out on Rent"
          value={activeRentalCount}
          icon={<Ticket />}
          isLoading={isLoading}
        />
      </motion.div>
      <motion.div variants={staggerItem} className="col-span-2 md:col-span-1">
        <StatCard
          label="Pending Payments"
          value={pendingPaymentCount}
          icon={<Clock />}
          isLoading={isLoading}
        />
      </motion.div>
    </motion.div>
  );
}

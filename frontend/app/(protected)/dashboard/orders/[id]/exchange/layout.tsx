"use client";

import {useState} from "react";
import {useParams} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {useAuth} from "@/features/auth/hooks/useAuth";
import {fetchOrderByIdService} from "@/features/user-dashboard/orders/services/orderService";
import {canExchangeUnit, ExchangeDraftContext, type ExchangeDraftPick} from "@/features/user-dashboard/orders/exchangePicker";
import {BrowseGridSkeleton} from "@/features/user-dashboard/browse-tab/components/Skeleton";
import {NotFoundView} from "@/features/reusable/NotFoundView";
import {Button} from "@/components/ui/button";
import Link from "next/link";

export default function ExchangeLayout({children}: {children: React.ReactNode}) {
  const {id} = useParams<{id: string}>();
  const {user, isLoading} = useAuth();
  const [activeCopy, setActiveCopy] = useState<{itemIndex: number; copy: number} | null>(null);
  const [picks, setPicks] = useState<ExchangeDraftPick[]>([]);
  const query = useQuery({
    queryKey: ["exchange-order", user?._id, id],
    queryFn: () => fetchOrderByIdService(id),
    enabled: !!user,
    retry: false,
    refetchOnMount: "always",
  });

  const order = query.data;
  const eligible = user && order?.type === "purchase" && order.userID === user._id &&
    order.items.some((_, index) => canExchangeUnit(order, index));
  if (isLoading || query.isLoading || (query.isFetching && !eligible)) {
    return <BrowseGridSkeleton label="Loading exchange outfits" />;
  }

  if (!order || !eligible || query.isError) {
    return (
      <NotFoundView
        code=""
        title="Exchange unavailable"
        description="This purchase has no items available for exchange."
        actions={<Button asChild variant="outline"><Link href="/dashboard/orders">Back to orders</Link></Button>}
      />
    );
  }

  return (
    <ExchangeDraftContext.Provider value={{
      orderId: id,
      order,
      activeCopy,
      picks,
      selectCopy: setActiveCopy,
      addPick: (pick) => {
        if (!activeCopy || pick.itemIndex !== activeCopy.itemIndex || pick.quantity !== 1) return;
        const {itemIndex, copy} = activeCopy;
        setPicks((current) => current.some((entry) => entry.itemIndex === itemIndex && entry.copy === copy)
          ? current : [...current, {...pick, copy}]);
        setActiveCopy(null);
      },
      removePick: (pick) => setPicks((current) => current.filter((entry) => entry !== pick)),
    }}>
      {children}
    </ExchangeDraftContext.Provider>
  );
}

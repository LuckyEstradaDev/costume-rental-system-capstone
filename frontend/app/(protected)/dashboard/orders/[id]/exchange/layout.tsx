"use client";

import {useState} from "react";
import {useParams} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {useAuth} from "@/features/auth/hooks/useAuth";
import {fetchOrderByIdService} from "@/features/user-dashboard/orders/services/orderService";
import {canExchangeUnit, ExchangeDraftContext, type ExchangePick} from "@/features/user-dashboard/orders/exchangePicker";
import {BrowseGridSkeleton} from "@/features/user-dashboard/browse-tab/components/Skeleton";
import {NotFoundView} from "@/features/reusable/NotFoundView";
import {Button} from "@/components/ui/button";
import Link from "next/link";

export default function ExchangeLayout({children}: {children: React.ReactNode}) {
  const {id} = useParams<{id: string}>();
  const {user, isLoading} = useAuth();
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [picks, setPicks] = useState<ExchangePick[]>([]);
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
      quantities,
      picks,
      setQuantity: (index, quantity) => {
        setQuantities((current) => ({...current, [index]: quantity}));
        if (quantity < picks.filter((pick) => pick.itemIndex === index).reduce((sum, pick) => sum + pick.quantity, 0)) {
          setPicks((current) => current.filter((pick) => pick.itemIndex !== index));
        }
      },
      addPick: (pick) => setPicks((current) => {
        const match = current.find((entry) => entry.itemIndex === pick.itemIndex &&
          entry.outfitId === pick.outfitId && entry.variantId === pick.variantId && entry.size === pick.size);
        return match ? current.map((entry) => entry === match
          ? {...entry, quantity: entry.quantity + pick.quantity}
          : entry) : [...current, pick];
      }),
      removePick: (pick) => setPicks((current) => current.filter((entry) => entry !== pick)),
    }}>
      {children}
    </ExchangeDraftContext.Provider>
  );
}

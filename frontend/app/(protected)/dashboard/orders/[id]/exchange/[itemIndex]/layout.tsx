"use client";
import {useParams, useRouter} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {useAuth} from "@/features/auth/hooks/useAuth";
import {fetchOrderByIdService} from "@/features/user-dashboard/orders/services/orderService";
import {canExchangeUnit, countPickedUnits, ExchangeContext, exchangePath} from "@/features/user-dashboard/orders/exchangePicker";
import {BrowseGridSkeleton} from "@/features/user-dashboard/browse-tab/components/Skeleton";
import {NotFoundView} from "@/features/reusable/NotFoundView";
import {Button} from "@/components/ui/button";
import Link from "next/link";

export default function ExchangeLayout({children}: {children: React.ReactNode}) {
  const {id, itemIndex} = useParams<{id: string; itemIndex: string}>();
  const router = useRouter();
  const {user, isLoading} = useAuth();
  const query = useQuery({
    queryKey: ["exchange-order", user?._id, id], queryFn: () => fetchOrderByIdService(id),
    enabled: !!user, retry: false, refetchOnMount: "always",
  });
  const order = query.data;
  const index = Number(itemIndex);
  const isEligible = user && order?.type === "purchase" && order.userID === user._id &&
    /^\d+$/.test(itemIndex) && canExchangeUnit(order, index);

  if (isLoading || query.isLoading || (query.isFetching && !isEligible)) {
    return <BrowseGridSkeleton label="Loading exchange outfits" />;
  }

  if (!isEligible || query.isError) {
    return (
      <NotFoundView
        code=""
        title="Exchange unavailable"
        description="This purchase item is unavailable for exchange."
        actions={
          <Button asChild variant="outline">
            <Link href="/dashboard/orders">Back to orders</Link>
          </Button>
        }
      />
    );
  }
  const item = order.items[index];
  const picked = countPickedUnits(order, index);
  const eligible = order.items.map((original, i) => ({original, i})).filter(({i}) => canExchangeUnit(order, i));
  return <ExchangeContext.Provider value={{orderId: id, itemIndex: index, originalPrice: item.price, category: item.category, originalId: item.outfitId, picked, quantity: item.quantity}}>
    <section className="mb-6 space-y-2" aria-label="Exchange selection progress">
      <p className="text-lg font-semibold text-primary">Choose replacements for {item.name}</p>
      <p className="text-base text-foreground">{picked} of {item.quantity} picked · {item.quantity - picked} left to pick</p>
      <progress aria-label="Replacements picked" value={picked} max={item.quantity} className="h-2 w-full max-w-sm accent-primary" />
    </section>
    {eligible.length > 1 && <label className="mb-4 block">Outfit to exchange
      <select className="block w-full rounded-md border p-2" value={index}
        onChange={event => router.push(exchangePath(id, Number(event.target.value)))}>
        {eligible.map(({original, i}) => <option key={i} value={i}>{original.name} · {original.color} · {original.size}</option>)}
      </select>
    </label>}
    {children}
  </ExchangeContext.Provider>;
}

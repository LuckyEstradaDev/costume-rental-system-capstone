"use client";
import {useParams, useRouter} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {useAuth} from "@/features/auth/hooks/useAuth";
import {fetchOrderByIdService} from "@/features/user-dashboard/orders/services/orderService";
import {canExchangeUnit, ExchangeContext, exchangePath} from "@/features/user-dashboard/orders/exchangePicker";
import {BrowseGridSkeleton} from "@/features/user-dashboard/browse-tab/components/Skeleton";

export default function ExchangeLayout({children}: {children: React.ReactNode}) {
  const {id, itemIndex} = useParams<{id: string; itemIndex: string}>();
  const router = useRouter();
  const {user, isLoading} = useAuth();
  const query = useQuery({
    queryKey: ["exchange-order", user?._id, id], queryFn: () => fetchOrderByIdService(id),
    enabled: !!user, retry: false, refetchOnMount: "always",
  });
  if (isLoading || (user && query.isLoading)) return <BrowseGridSkeleton />;
  const order = query.data;
  const index = Number(itemIndex);
  if (!user || query.isError || !order || order.type !== "purchase" || order.userID !== user._id ||
      !/^\d+$/.test(itemIndex) || !canExchangeUnit(order, index)) return <p>This purchase item is unavailable for exchange.</p>;
  const item = order.items[index];
  const eligible = order.items.map((original, i) => ({original, i})).filter(({i}) => canExchangeUnit(order, i));
  return <ExchangeContext.Provider value={{orderId: id, itemIndex: index, originalPrice: item.price, category: item.category, originalId: item.outfitId}}>
    {eligible.length > 1 && <label className="mb-4 block">Outfit to exchange
      <select className="block w-full rounded-md border p-2" value={index}
        onChange={event => router.push(exchangePath(id, Number(event.target.value)))}>
        {eligible.map(({original, i}) => <option key={i} value={i}>{original.name} · {original.color} · {original.size}</option>)}
      </select>
    </label>}
    {children}
  </ExchangeContext.Provider>;
}

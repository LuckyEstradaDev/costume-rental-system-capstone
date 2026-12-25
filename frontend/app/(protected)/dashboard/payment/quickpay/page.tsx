import {QuickPayCheckout} from "@/features/user-dashboard/payment/components/QuickPayCheckout";

export default async function QuickPayPage({searchParams}: {searchParams: Promise<{order_id?: string}>}) {
  const {order_id} = await searchParams;
  return <QuickPayCheckout reference={typeof order_id === "string" ? order_id : ""} />;
}

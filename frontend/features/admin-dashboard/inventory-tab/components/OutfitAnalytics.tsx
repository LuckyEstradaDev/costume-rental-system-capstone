import {StatCard} from "@/components/ui/stat-card";
import {
  CalendarCheck,
  TShirt,
  Warning,
  WarningCircle,
} from "@/components/ui/stat-icons";
import {fetchOutfitStats} from "../services/outfitService";
import {useQuery} from "@tanstack/react-query";

export default function OutfitAnalytics() {
  const {data, isLoading, isError} = useQuery({
    queryKey: ["outfit-stats"],
    queryFn: fetchOutfitStats,
  });

  const stats = [
    {
      label: "Total Outfits",
      value: Number(data?.totalOutfits) || 0,
      context: "In your catalog",
      icon: <TShirt />,
    },
    {
      label: "Low Stocks",
      value: Number(data?.lowStockOutfits?.[0]?.count) || 0,
      context: "Running low on stock",
      icon: <Warning />,
    },
    {
      label: "Out on Rent",
      value: Number(data?.rentedOutfits) || 0,
      context: "Currently out on rent",
      icon: <CalendarCheck />,
    },
    {
      label: "Damaged Outfits",
      value: data?.damagedOutfits ?? 0,
      context: "Held for damage or under repair",
      icon: <WarningCircle />,
    },
  ];

  return (
    <div className="grid min-w-0 w-full grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-4">
      {stats.map(({label, value, context, icon}) => (
        <StatCard
          key={label}
          label={label}
          value={isError ? "-" : value}
          context={context}
          icon={icon}
          isLoading={isLoading}
        />
      ))}
    </div>
  );
}

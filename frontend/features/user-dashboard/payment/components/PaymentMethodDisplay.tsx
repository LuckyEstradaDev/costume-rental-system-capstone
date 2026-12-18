import Image, {type StaticImageData} from "next/image";
import {HandCoins} from "lucide-react";
import cardLogo from "@/assets/payment_logos/mastercard-alt.svg";
import gcashLogo from "@/assets/payment_logos/gcash_logo.png";
import mayaLogo from "@/assets/payment_logos/maya_logo.png";
import qrphLogo from "@/assets/payment_logos/qrph_logo.png";
import {formatStatusLabel} from "@/lib/formatters";
import {cn} from "@/lib/utils";
import {METHOD_LABELS, ONLINE_PAYMENT_METHODS, type OnlinePaymentMethod} from "../types/IPaymongo";

export const METHOD_LOGOS: Record<OnlinePaymentMethod, StaticImageData> = {
  card: cardLogo,
  gcash: gcashLogo,
  paymaya: mayaLogo,
  qrph: qrphLogo,
};

export function PaymentMethodDisplay({method}: {method?: string | null}) {
  const normalized = method?.trim().toLowerCase();
  if (normalized === "credits") return <>Rental credit or cash deposit</>;

  if (normalized === "cash" || normalized === "cash on hand") {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap align-middle">
        <HandCoins aria-hidden="true" className="size-4 shrink-0" />
        Cash
      </span>
    );
  }

  const key = normalized === "maya" ? "paymaya" : normalized === "qr ph" ? "qrph" : normalized;
  const onlineMethod = ONLINE_PAYMENT_METHODS.find((value) => value === key);
  if (!onlineMethod) return <>{formatStatusLabel(method)}</>;

  return (
    <Image
      src={METHOD_LOGOS[onlineMethod]}
      alt={METHOD_LABELS[onlineMethod]}
      unoptimized
      className={cn(
        "inline-block w-auto max-w-full object-contain align-middle",
        onlineMethod === "gcash" ? "h-8" : onlineMethod === "card" ? "h-6" : "h-4",
      )}
    />
  );
}

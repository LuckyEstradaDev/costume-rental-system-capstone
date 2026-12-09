import {CalendarBlankIcon, ShoppingBagIcon} from "@phosphor-icons/react/ssr";

export function ProductPricePanel({rental, purchase}: {rental?: string; purchase?: string}) {
  if (!rental && !purchase) return null;

  return (
    <dl className="flex flex-col divide-y divide-primary-foreground/20 rounded-lg bg-primary text-primary-foreground sm:flex-row sm:divide-x sm:divide-y-0">
      {rental && <Price amount={rental} label="Rental" icon={CalendarBlankIcon} />}
      {purchase && <Price amount={purchase} label="Purchase" icon={ShoppingBagIcon} />}
    </dl>
  );
}

function Price({amount, label, icon: Icon}: {amount: string; label: string; icon: typeof CalendarBlankIcon}) {
  return (
    <div className="relative min-w-0 flex-1 space-y-2 overflow-hidden py-5 pl-20 pr-3">
      <Icon aria-hidden="true" className="pointer-events-none absolute inset-y-2 left-3 h-[calc(100%-1rem)] w-14" weight="fill" />
      <dt className="text-[21px] font-semibold leading-tight">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{amount}</dd>
    </div>
  );
}

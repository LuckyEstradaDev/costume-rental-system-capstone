export function ProductPricePanel({rental, purchase}: {rental?: string; purchase?: string}) {
  if (!rental && !purchase) return null;

  return (
    <dl className="flex flex-col divide-y divide-border border-y border-border sm:flex-row sm:divide-x sm:divide-y-0">
      {rental && <Price amount={rental} label="Rental" />}
      {purchase && <Price amount={purchase} label="Purchase" />}
    </dl>
  );
}

function Price({amount, label}: {amount: string; label: string}) {
  return (
    <div className="min-w-0 flex-1 space-y-1 py-5 sm:px-6 sm:first:pl-0">
      <dt className="text-base text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums text-primary">{amount}</dd>
    </div>
  );
}

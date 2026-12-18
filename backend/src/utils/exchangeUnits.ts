import type {OrderModel} from "../models/OrderModel.js";

type ExchangeOrder = InstanceType<typeof OrderModel>;

export function assignExchangeUnits(
  items: readonly {quantity: number}[],
  exchanges: readonly {itemIndex: number; originalUnits?: number[]; status: string; damagedQuantity?: number | null; replacement: {quantity: number}}[],
) {
  const used = items.map(() => new Set<number>());
  for (const {itemIndex, originalUnits} of exchanges) {
    for (const unit of originalUnits ?? []) used[itemIndex]?.add(unit);
  }

  return exchanges.map((entry) => {
    if (entry.originalUnits?.length) return [...entry.originalUnits];
    const reserved = used[entry.itemIndex];
    const item = items[entry.itemIndex];
    if (!reserved || !item) return [];
    const quantity = entry.replacement.quantity + (entry.status === "declined" ? 0 : entry.damagedQuantity ?? 0);
    const units: number[] = [];
    for (let unit = 1; unit <= item.quantity && units.length < quantity; unit++) {
      if (reserved.has(unit)) continue;
      reserved.add(unit);
      units.push(unit);
    }
    return units;
  });
}

export function splitExchangeUnits(
  order: ExchangeOrder,
  entry: ExchangeOrder["exchanges"][number],
  assigned: number[],
  selected: number[],
) {
  const remaining = assigned.filter((unit) => !selected.includes(unit));
  if (remaining.length) {
    order.exchanges.push({
      itemIndex: entry.itemIndex,
      originalUnits: remaining,
      requestedAt: entry.requestedAt,
      replacement: {...entry.toObject().replacement, quantity: remaining.length},
    });
  }
  entry.originalUnits = selected;
  entry.replacement.quantity = selected.length;
}

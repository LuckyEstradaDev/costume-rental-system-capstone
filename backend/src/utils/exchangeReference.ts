import type {Snapshot} from "../interfaces/ISnapshot.js";

export function exchangeItemKey(itemIndex: number, {outfitId, variantId, size, price}: Pick<Snapshot, "outfitId" | "variantId" | "size" | "price">) {
  return JSON.stringify([itemIndex, outfitId, variantId, size, price]);
}

export function exchangeReference(id: string) {
  return `EX-${id.toUpperCase()}`;
}

import type {IPackageCartItem} from "../interfaces/IPackageCartItem.js";
import type {Snapshot} from "../interfaces/ISnapshot.js";
import {OutfitRepository} from "../repositories/OutfitRepository.js";
import {PackageRepository} from "../repositories/PackageRepository.js";
import {HTTPError} from "../utils/HttpError.js";
import {isObjectId} from "../utils/entityIdentifier.js";

const outfitRepo = new OutfitRepository();
const packageRepo = new PackageRepository();

type CheckoutMode = "purchase" | "rental";

export async function validateCheckoutOutfits(
  items: Snapshot[],
  mode: CheckoutMode,
  packageName?: string,
) {
  const lookups = items.map((item) => {
    const id = typeof item.outfitId === "string" ? item.outfitId.trim() : "";
    if (id) return {id, identifier: isObjectId(id) ? id : ""};
    const reference = typeof item.outfitReferenceID === "string" ? item.outfitReferenceID.trim().toUpperCase() : "";
    return {reference, identifier: reference};
  });
  const ids = [...new Set(lookups.map(({identifier}) => identifier).filter(Boolean))];
  const outfits = await Promise.all(ids.map((id) => outfitRepo.getOutfitById(id)));
  const outfitsById = new Map(ids.map((id, index) => [id, outfits[index]]));

  return items.map((item, index) => {
    const lookup = lookups[index];
    const outfit = outfitsById.get(lookup?.identifier ?? "");
    const label = packageName
      ? `“${item.name}” in package “${packageName}”`
      : `Outfit “${item.name}”`;
    const selection = packageName ? "package" : "outfit";
    if (!outfit || (lookup?.id ? String(outfit._id) !== lookup.id.toLowerCase() : outfit.referenceID !== lookup?.reference)) {
      throw new HTTPError(
        `${label} is no longer available. Return to your cart and remove the ${selection}.`,
        409,
      );
    }
    const variant = outfit.variants.find(
      (entry) => String(entry._id) === item.variantId,
    );
    const currentPrice = mode === "rental" ? outfit.rentalPrice : outfit.price;
    if (
      !variant?.sizes.some((entry) => entry.size === item.size) ||
      variant.color !== item.color ||
      outfit.name !== item.name ||
      outfit.category !== item.category ||
      (!packageName && Number(currentPrice ?? 0) !== item.price)
    ) {
      throw new HTTPError(
        `${label} was updated. Return to your cart, remove the ${selection}, and select it again from Browse.`,
        409,
      );
    }
    return {
      item: {...item, outfitId: String(outfit._id), outfitReferenceID: outfit.referenceID ?? null},
      purchasePrice: outfit.price,
    };
  });
}

function lockRentalPrices(item: Snapshot, purchasePrice: unknown, rentalPrice: number): Snapshot {
  if (purchasePrice == null) throw new HTTPError("The standalone purchase price is unavailable.", 409);
  const damagePurchasePriceCents = Math.round(Number(purchasePrice) * 100);
  const damageRentalCreditCents = Math.round(rentalPrice * 100);
  if (![damagePurchasePriceCents, damageRentalCreditCents].every((cents) => Number.isSafeInteger(cents) && cents >= 0)) {
    throw new HTTPError("The outfit prices could not be confirmed. Refresh the cart and try again.", 409);
  }
  return {...item, damagePurchasePriceCents, damageRentalCreditCents};
}

export async function validateRentalOutfits(items: Snapshot[]) {
  const outfits = await validateCheckoutOutfits(items, "rental");
  return outfits.map(({item, purchasePrice}) => lockRentalPrices(item, purchasePrice, item.price));
}

export async function validateCheckoutPackages(
  packages: IPackageCartItem[],
  mode: CheckoutMode,
) {
  const currentPackages = await Promise.all(
    packages.map((item) => packageRepo.getPackageById(item.packageId)),
  );
  const checkoutItems: Snapshot[] = [];

  for (const [index, item] of packages.entries()) {
    const current = currentPackages[index];
    if (!current) {
      throw new HTTPError(
        `Package “${item.name}” is no longer available. Return to your cart and remove it.`,
        409,
      );
    }

    const updated = new HTTPError(
      `Package “${item.name}” was updated. Return to your cart, remove it, and configure the package again.`,
      409,
    );
    if (
      current.name !== item.name ||
      current.mode !== item.mode ||
      (current.mode !== "both" && current.mode !== mode)
    ) {
      throw updated;
    }

    const quantities = new Map<string, number>();
    const configById = new Map(current.items.map((config) => [String(config._id), config]));
    let total = 0;

    const outfits = await validateCheckoutOutfits(item.items, mode, item.name);
    for (const {item: outfit, purchasePrice} of outfits) {
      const config = configById.get(outfit.outfitId);
      if (!config) throw updated;
      const currentPrice =
        mode === "rental" ? config.rentalPackagePrice : config.purchasePackagePrice;
      const snapshotPrice = mode === "rental" ? outfit.rentalPrice : outfit.price;
      if (snapshotPrice != null && snapshotPrice !== (currentPrice ?? 0)) throw updated;
      total += (currentPrice ?? 0) * outfit.quantity;
      quantities.set(outfit.outfitId, (quantities.get(outfit.outfitId) ?? 0) + outfit.quantity);
      checkoutItems.push(mode === "rental"
        ? lockRentalPrices({...outfit, rentalPrice: currentPrice ?? 0}, purchasePrice, currentPrice ?? 0) : outfit);
    }

    const snapshotTotal = mode === "rental" ? item.rentalTotal : item.purchaseTotal;
    if (
      current.items.some((config) => (quantities.get(String(config._id)) ?? 0) < config.minimumQuantity) ||
      Math.round(total * 100) !== Math.round((snapshotTotal ?? 0) * 100)
    ) {
      throw updated;
    }

  }
  return checkoutItems;
}

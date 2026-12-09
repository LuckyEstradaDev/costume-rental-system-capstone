import type {IPackageCartItem} from "../interfaces/IPackageCartItem.js";
import type {Snapshot} from "../interfaces/ISnapshot.js";
import {OutfitRepository} from "../repositories/OutfitRepository.js";
import {PackageRepository} from "../repositories/PackageRepository.js";
import {HTTPError} from "../utils/HttpError.js";

const outfitRepo = new OutfitRepository();
const packageRepo = new PackageRepository();

type CheckoutMode = "purchase" | "rental";

export async function validateCheckoutOutfits(
  items: Snapshot[],
  mode: CheckoutMode,
  packageName?: string,
) {
  const ids = [...new Set(items.map((item) => item.outfitId))];
  const outfits = await Promise.all(ids.map((id) => outfitRepo.getOutfitById(id)));
  const outfitsById = new Map(ids.map((id, index) => [id, outfits[index]]));

  for (const item of items) {
    const outfit = outfitsById.get(item.outfitId);
    const label = packageName
      ? `“${item.name}” in package “${packageName}”`
      : `Outfit “${item.name}”`;
    const selection = packageName ? "package" : "outfit";
    if (!outfit) {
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
  }
}

export async function validateCheckoutPackages(
  packages: IPackageCartItem[],
  mode: CheckoutMode,
) {
  const currentPackages = await Promise.all(
    packages.map((item) => packageRepo.getPackageById(item.packageId)),
  );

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

    for (const outfit of item.items) {
      const config = configById.get(outfit.outfitId);
      if (!config) throw updated;
      const currentPrice =
        mode === "rental" ? config.rentalPackagePrice : config.purchasePackagePrice;
      const snapshotPrice = mode === "rental" ? outfit.rentalPrice : outfit.price;
      if (snapshotPrice !== undefined && snapshotPrice !== (currentPrice ?? 0)) throw updated;
      total += (currentPrice ?? 0) * outfit.quantity;
      quantities.set(outfit.outfitId, (quantities.get(outfit.outfitId) ?? 0) + outfit.quantity);
    }

    const snapshotTotal = mode === "rental" ? item.rentalTotal : item.purchaseTotal;
    if (
      current.items.some((config) => (quantities.get(String(config._id)) ?? 0) < config.minimumQuantity) ||
      Math.round(total * 100) !== Math.round((snapshotTotal ?? 0) * 100)
    ) {
      throw updated;
    }

    await validateCheckoutOutfits(item.items, mode, item.name);
  }
}

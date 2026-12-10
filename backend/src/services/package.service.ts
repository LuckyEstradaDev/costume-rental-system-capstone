import mongoose from "mongoose";
import type {IPackage} from "../interfaces/IPackage.js";
import {OutfitModel} from "../models/OutfitModel.js";
import {PackageRepository} from "../repositories/PackageRepository.js";
import {HTTPError} from "../utils/HttpError.js";

const packageRepo = new PackageRepository();

const validatePackageOutfits = async (
  branch: IPackage["branch"],
  items: ReadonlyArray<{_id: string | mongoose.Types.ObjectId}>,
) => {
  if (branch !== "main" && branch !== "stadium") {
    throw new HTTPError("Choose a valid package branch.", 400);
  }

  if (!Array.isArray(items) || items.some((item) => !item?._id || !mongoose.isValidObjectId(item._id))) {
    throw new HTTPError("Choose valid outfits for this package.", 400);
  }

  const outfitIds = items.map((item) => String(item._id));
  const matchingCount = await OutfitModel.countDocuments({
    _id: {$in: outfitIds},
    branch,
  });
  if (matchingCount !== new Set(outfitIds).size) {
    throw new HTTPError("All package outfits must belong to the selected branch.", 400);
  }
};

const withTotals = async (packageItem: unknown) => {
  const packageData = packageItem as {
    items?: {
      minimumQuantity?: number;
      rentalPackagePrice?: number | null;
      purchasePackagePrice?: number | null;
    }[];
  };
  const items = packageData.items ?? [];

  return {
    ...(packageItem as object),
    purchaseTotal: items.reduce(
      (total, item) =>
        total + (item.purchasePackagePrice ?? 0) * (item.minimumQuantity ?? 1),
      0,
    ),
    rentalTotal: items.reduce(
      (total, item) =>
        total + (item.rentalPackagePrice ?? 0) * (item.minimumQuantity ?? 1),
      0,
    ),
  };
};

export const createPackageService = async (data: IPackage) => {
  if (
    !Array.isArray(data?.imageURL) ||
    data.imageURL.length === 0 ||
    data.imageURL.some((image) => typeof image !== "string" || !image.trim())
  ) {
    throw new HTTPError("At least one package picture is required.", 400);
  }

  if (!data.branch) throw new HTTPError("Choose a package branch.", 400);
  await validatePackageOutfits(data.branch, data.items);
  return withTotals((await packageRepo.createPackage(data)).toObject());
};

export const getAllPackagesService = async () => {
  const packages = await packageRepo.getAllPackages();
  return Promise.all(packages.map((item) => withTotals(item.toObject())));
};

export const getPackageByIdService = async (id: string) => {
  const item = await packageRepo.getPackageById(id);
  return item ? await withTotals(item.toObject()) : item;
};

export const updatePackageService = async (
  id: string,
  updateData: Partial<IPackage>,
) => {
  const existing = await packageRepo.getPackageById(id);
  if (!existing) return null;
  if (updateData.branch !== undefined && updateData.branch !== "main" && updateData.branch !== "stadium") {
    throw new HTTPError("Choose a valid package branch.", 400);
  }
  const branch = updateData.branch ?? existing.branch;
  if (branch) {
    await validatePackageOutfits(branch, updateData.items ?? existing.items);
  }
  const item = await packageRepo.updatePackage(id, updateData);
  return item ? await withTotals(item.toObject()) : item;
};

export const deletePackageService = async (id: string) => {
  return packageRepo.deletePackage(id);
};

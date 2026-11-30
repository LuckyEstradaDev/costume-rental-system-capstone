import type {IPackage} from "../interfaces/IPackage.js";
import {PackageRepository} from "../repositories/PackageRepository.js";
import {isObjectIdOrHexString} from "mongoose";
import {HTTPError} from "../utils/HttpError.js";

const packageRepo = new PackageRepository();

async function validatePackageBranch(branch: unknown, items: unknown) {
  if (branch !== "main" && branch !== "stadium") {
    throw new HTTPError("Choose a branch for this package.", 400);
  }

  if (!Array.isArray(items) || !items.length) {
    throw new HTTPError("Choose at least one outfit for this package.", 400);
  }

  const ids = new Set<string>();
  for (const item of items) {
    if (!isObjectIdOrHexString(item?._id)) {
      throw new HTTPError("One or more selected outfits are invalid.", 400);
    }
    ids.add(String(item._id).toLowerCase());
  }

  if (await packageRepo.countOutfitsInBranch([...ids], branch) !== ids.size) {
    throw new HTTPError("All package outfits must belong to the selected branch.", 400);
  }
  return branch;
}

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
  await validatePackageBranch(data.branch, data.items);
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
  const current = await packageRepo.getPackageById(id);
  if (!current) return null;

  const branch = updateData.branch === undefined ? current.branch : updateData.branch;
  const items = updateData.items === undefined ? current.items : updateData.items;
  const validatedBranch = await validatePackageBranch(branch, items);

  const item = await packageRepo.updatePackage(String(current._id), {
    ...updateData,
    branch: validatedBranch,
    items: updateData.items ?? current.toObject().items.map((entry) => ({
      ...entry,
      _id: String(entry._id),
    })),
  });
  return item ? await withTotals(item.toObject()) : item;
};

export const deletePackageService = async (id: string) => {
  return packageRepo.deletePackage(id);
};

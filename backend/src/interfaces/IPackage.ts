import type {OutfitBranch} from "./IOutfit.js";

export type PackageMode = "rental" | "purchase" | "both";

export interface IPackage {
  _id?: string;
  referenceID?: string;
  name: string;
  branch?: OutfitBranch;
  imageURL: string[];
  items: {
    _id: string;
    minimumQuantity: number;
    rentalPackagePrice?: number | null;
    purchasePackagePrice?: number | null;
  }[];
  mode: PackageMode;
  purchaseTotal?: number;
  rentalTotal?: number;
}

import type {OutfitBranch} from "../../inventory-tab/types/IOutfit";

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
  mode: "rental" | "purchase" | "both";
  purchaseTotal?: number;
  rentalTotal?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

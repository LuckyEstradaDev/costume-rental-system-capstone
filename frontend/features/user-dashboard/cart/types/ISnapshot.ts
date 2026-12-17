import type {OutfitBranch} from "@/features/admin-dashboard/inventory-tab/types/IOutfit";

export interface Snapshot {
  outfitId: string;
  outfitReferenceID?: string | null;
  variantId: string;
  size: string;
  color: string;
  quantity: number;
  name: string;
  category: string;
  branch?: OutfitBranch | null;
  imageURL: string;
  price: number;
  rentalPrice?: number;
  damagePurchasePriceCents?: number;
  damageRentalCreditCents?: number;
  createdAt?: string | Date;
}

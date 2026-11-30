"use client";

import {Shirt} from "lucide-react";
import {OutfitCard} from "@/features/user-dashboard/browse-tab/components/OutfitCard";
import type {BrowsePriceMode} from "@/features/user-dashboard/browse-tab/components/BrowsePriceModeSlider";
import {usePackage} from "../hooks/usePackage";

export function OutfitPickerStep({priceMode}: {priceMode: BrowsePriceMode}) {
  const {outfits, selectOutfit, getOutfitCurrentQty, getMinQuantity, packageItem} = usePackage();

  return (
    <div className="space-y-4">
      <h3 className="flex items-center gap-2 text-lg font-semibold text-primary">
        <Shirt aria-hidden className="size-5 text-muted-foreground" />
        Select an outfit
      </h3>
      <div className="grid min-w-0 grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {outfits.map((outfit) => {
          const outfitId = outfit._id;
          if (!outfitId) return null;

          const config = packageItem.items.find((item) => item._id === outfitId);
          const unitPrice = Number(
            priceMode === "rent" ? config?.rentalPackagePrice : config?.purchasePackagePrice,
          ) || 0;

          return (
            <OutfitCard
              key={outfitId}
              outfit={outfit}
              priceMode={priceMode}
              packageSelection={{
                onSelect: () => selectOutfit(outfit),
                picked: getOutfitCurrentQty(outfitId),
                minimum: getMinQuantity(outfitId),
                unitPrice,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

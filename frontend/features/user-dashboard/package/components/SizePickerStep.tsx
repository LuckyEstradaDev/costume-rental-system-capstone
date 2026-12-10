"use client";

import {Ruler as EmptyIcon} from "lucide-react";
import {EmptyState} from "@/components/ui/empty-state";
import {ArrowLeft, Ruler} from "lucide-react";
import {Skeleton} from "@/components/ui/skeleton";
import {compareSizes, formatSizeLabel} from "@/lib/size";
import {cn} from "@/lib/utils";
import {usePackage} from "../hooks/usePackage";
import {useEffect, useMemo, useState} from "react";
import {OutfitSizeChartSidebar} from "@/features/user-dashboard/browse-tab/components/OutfitSizeChartSidebar";

export function SizePickerStep() {
  const {
    activeOutfit,
    selectedColor,
    selectedVariant,
    selections,
    selectSize,
    goBack,
  } = usePackage();

  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    // on first render, deduct the selections to the outfits

    setTimeout(() => {
      setLoading(false);
    }, 300);
  }, [selections]);

  const sizes = useMemo(() => {
    if (!activeOutfit || !selectedVariant) return [];
    return selectedVariant.sizes
      .map((sizeOption) => {
        const taken = selections
          .filter(
            (sel) =>
              sel.outfitId === activeOutfit._id && sel.size === sizeOption.size,
          )
          .reduce((sum, sel) => sum + sel.quantity, 0);
        return {...sizeOption, stock: Math.max(0, sizeOption.stock - taken)};
      })
      .sort((a, b) => compareSizes(a.size, b.size));
  }, [activeOutfit, selectedVariant, selections]);

  if (!activeOutfit || !selectedVariant) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={goBack}
          className="mt-0.5 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border bg-background transition-colors hover:bg-muted"
        >
          <ArrowLeft className="size-4 text-primary" />
        </button>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-2 text-lg font-semibold text-primary">
              <Ruler className="size-4 text-primary" />
              Select a size
            </h3>
          </div>
        </div>
        <div className="ml-auto"><OutfitSizeChartSidebar variants={[selectedVariant]} /></div>
      </div>

      {sizes.length === 0 ? (
        <EmptyState icon={EmptyIcon} title="No sizes available for this color" className="min-h-0 py-6" />
      ) : (
        <div className="flex flex-wrap gap-2">
          {loading ? (
            <>
              {Array.from({length: sizes.length}).map((_, i) => (
                <Skeleton
                  key={i}
                  aria-hidden
                  className="size-12 rounded-xl"
                />
              ))}
            </>
          ) : (
            sizes.map((sizeOption) => {
              const size = sizeOption.size || "One Size";
              const sizeLabel = formatSizeLabel(size);
              const isAvailable = sizeOption.stock > 0;
              return (
                <div key={`${selectedVariant._id ?? selectedColor}-${size}`} className="flex flex-col items-center gap-1">
                  <button
                    type="button"
                    onClick={() => selectSize(size)}
                    disabled={!isAvailable}
                    aria-label={`Size ${sizeLabel}, ${isAvailable ? `${sizeOption.stock} in stock` : "sold out"}`}
                    className={cn(
                      "size-12 rounded-xl border text-sm font-semibold transition-all duration-200",
                      isAvailable
                        ? "cursor-pointer border-primary bg-background text-primary hover:bg-primary-hover hover:text-primary-foreground"
                        : "cursor-not-allowed border-border bg-muted/50 text-muted-foreground",
                    )}
                  >
                    {sizeLabel}
                  </button>
                  <span
                    className={cn(
                      "text-center text-[10px] leading-tight",
                      isAvailable
                        ? "text-muted-foreground"
                        : "text-destructive",
                    )}
                  >
                    {isAvailable
                      ? `${sizeOption.stock} in stock`
                      : "Out of stock"}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

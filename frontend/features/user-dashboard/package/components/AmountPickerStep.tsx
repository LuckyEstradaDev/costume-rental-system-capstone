"use client";

import {ArrowLeft, Minus, Plus, Package, Hash, AlertTriangle} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {usePackage} from "../hooks/usePackage";
import {OutfitSizeChartSidebar} from "@/features/user-dashboard/browse-tab/components/OutfitSizeChartSidebar";

export function AmountPickerStep() {
  const {
    activeOutfit,
    selectedVariant,
    selectedSize,
    selectedAmount,
    setSelectedAmount,
    commitSelection,
    goBack,
    getMaxAmount,
    getOutfitRemaining,
  } = usePackage();

  if (!activeOutfit || !selectedVariant || !selectedSize) return null;

  const maxAmount = Math.floor(getMaxAmount());
  const remaining = getOutfitRemaining(activeOutfit._id!);
  const sizeData = selectedVariant.sizes.find((s) => s.size === selectedSize);
  const stock = sizeData?.stock ?? 0;

  const canAdd = selectedAmount > 0 && selectedAmount <= maxAmount;

  const handleDecrement = () => {
    setSelectedAmount(Math.max(1, selectedAmount - 1));
  };

  const handleIncrement = () => {
    setSelectedAmount(Math.min(maxAmount, selectedAmount + 1));
  };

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
          <h3 className="flex items-center gap-2 text-lg font-semibold text-primary">
            <Hash className="size-4 text-primary" />
            Set quantity
          </h3>
        </div>
        <div className="ml-auto"><OutfitSizeChartSidebar variants={[selectedVariant]} activeSize={selectedSize} /></div>
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-3 text-center text-base">
          <div className="space-y-1">
            <p className="flex items-center justify-center gap-1 text-base font-semibold text-primary">
              <Package className="size-3.5 text-primary" />
              In stock
            </p>
            <p className="text-muted-foreground">{stock}</p>
          </div>
          <div className="space-y-1">
            <p className="flex items-center justify-center gap-1 text-base font-semibold text-primary">
              <AlertTriangle className="size-3.5 text-primary" />
              Still need
            </p>
            <p className="text-muted-foreground">{remaining}</p>
          </div>
          <div className="space-y-1">
            <p className="flex items-center justify-center gap-1 text-base font-semibold text-primary">
              <Hash className="size-3.5 text-primary" />
              Max allowed
            </p>
            <p className="text-muted-foreground">{maxAmount}</p>
          </div>
        </div>

        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={handleDecrement}
            disabled={selectedAmount <= 1}
            className="flex size-10 cursor-pointer items-center justify-center rounded-lg border bg-background transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Minus className="size-4 text-primary" />
          </button>
          <div className="min-w-[5rem] text-center">
            <Input
              type="text"
              inputMode="numeric"
              aria-label="Quantity"
              value={selectedAmount || ""}
              disabled={maxAmount < 1}
              onChange={(event) => {
                const value = event.target.value;
                if (/^[0-9]*$/.test(value)) {
                  setSelectedAmount(Math.min(Number(value), maxAmount));
                }
              }}
              className="h-10 w-24 text-center text-2xl font-bold tabular-nums md:text-2xl"
            />
            <p className="text-base text-muted-foreground">
              unit{selectedAmount === 1 ? "" : "s"}
            </p>
          </div>
          <button
            type="button"
            onClick={handleIncrement}
            disabled={selectedAmount >= maxAmount}
            className="flex size-10 cursor-pointer items-center justify-center rounded-lg border bg-background transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="size-4 text-primary" />
          </button>
        </div>
      </div>
      
      <div className="w-full flex items-center justify-center">
        <Button
          type="button"
          onClick={commitSelection}
          disabled={!canAdd}
          className="cursor-pointer gap-2 text-base"
          size="lg"
          >
          <Package className="size-4 text-white" />
          Add to Package
        </Button>
        </div>
    </div>
  );
}

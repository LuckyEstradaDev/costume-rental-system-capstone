import type {IPackageCartItem} from "../types/IPackageCartItem";
import {
  IOutfit,
  Variant,
  type OutfitBranch,
} from "@/features/admin-dashboard/inventory-tab/types/IOutfit";
import type {IPackage} from "@/features/admin-dashboard/packages/types/IPackage";
import {normalizeOutfitBranch} from "@/features/admin-dashboard/inventory-tab/constants/constants";
import {createContext, useCallback, useMemo, useState} from "react";

export type WizardStep = "outfit" | "color" | "size" | "amount";

export type PackageSelection = {
  outfitId: string;
  outfitReferenceID?: string;
  outfitName: string;
  variantId: string;
  color: string;
  size: string;
  quantity: number;
  purchasePrice: number;
  rentalPrice: number;
  category: string;
  branch?: OutfitBranch;
  imageURL: string;
};

function matchesSelection(
  selection: PackageSelection,
  outfitId: string,
  variant: Variant,
  size: string,
): boolean {
  return (
    selection.outfitId === outfitId &&
    selection.size === size &&
    (variant._id
      ? selection.variantId === variant._id
      : selection.color === variant.color)
  );
}

export type PackageContextValue = {
  currentStep: WizardStep;
  packageItem: IPackage;
  outfits: IOutfit[];

  activeOutfit: IOutfit | null;
  selectedColor: string;
  selectedVariant: Variant | null;
  selectedSize: string;
  selectedAmount: number;

  selections: PackageSelection[];

  selectOutfit: (outfit: IOutfit) => void;
  selectColor: (color: string) => void;
  selectSize: (size: string) => void;
  setSelectedAmount: (amount: number) => void;
  commitSelection: () => void;
  removeSelection: (index: number) => void;
  goBack: () => void;
  goToOutfitStep: () => void;

  buildPackagePayload: (selections: PackageSelection[]) => IPackageCartItem;

  getMinQuantity: (outfitId: string) => number;
  getOutfitCurrentQty: (outfitId: string) => number;
  getOutfitRemaining: (outfitId: string) => number;
  isOutfitComplete: (outfitId: string) => boolean;
  getAvailableStock: (size: string) => number;
  getMaxAmount: () => number;
};

export const PackageContext = createContext<PackageContextValue | undefined>(
  undefined,
);

type PackageProviderProps = {
  children: React.ReactNode;
  packageItem: IPackage;
  outfits: IOutfit[];
};

export function PackageProvider({
  children,
  packageItem,
  outfits,
}: PackageProviderProps) {
  const [currentStep, setCurrentStep] = useState<WizardStep>("outfit");
  const [activeOutfit, setActiveOutfit] = useState<IOutfit | null>(null);
  const [selectedColor, setSelectedColorState] = useState("");
  const [selectedVariant, setSelectedVariant] = useState<Variant | null>(null);
  const [selectedSize, setSelectedSizeState] = useState("");
  const [selectedAmount, setSelectedAmount] = useState(1);
  const [selections, setSelections] = useState<PackageSelection[]>([]);

  const getMinQuantity = useCallback(
    (outfitId: string) =>
      packageItem.items.find((item) => item._id === outfitId)
        ?.minimumQuantity ?? 1,
    [packageItem],
  );

  const getOutfitCurrentQty = useCallback(
    (outfitId: string) =>
      selections
        .filter((s) => s.outfitId === outfitId)
        .reduce((sum, s) => sum + s.quantity, 0),
    [selections],
  );

  const getOutfitRemaining = useCallback(
    (outfitId: string) =>
      Math.max(0, getMinQuantity(outfitId) - getOutfitCurrentQty(outfitId)),
    [getMinQuantity, getOutfitCurrentQty],
  );

  const isOutfitComplete = useCallback(
    (outfitId: string) => getOutfitRemaining(outfitId) === 0,
    [getOutfitRemaining],
  );

  const getAvailableStock = useCallback(
    (size: string) => {
      const outfitId = activeOutfit?._id;
      if (!outfitId || !selectedVariant) return 0;

      const stock = selectedVariant.sizes.find((option) => option.size === size)
        ?.stock ?? 0;
      const selectedQuantity = selections
        .filter((selection) =>
          matchesSelection(selection, outfitId, selectedVariant, size),
        )
        .reduce((sum, selection) => sum + selection.quantity, 0);

      return Math.max(0, stock - selectedQuantity);
    },
    [activeOutfit, selectedVariant, selections],
  );

  const getMaxAmount = useCallback(() => {
    const outfitId = activeOutfit?._id;
    if (!outfitId || !selectedSize) return 0;

    return Math.min(getAvailableStock(selectedSize), getOutfitRemaining(outfitId));
  }, [activeOutfit, selectedSize, getAvailableStock, getOutfitRemaining]);

  const selectOutfit = useCallback((outfit: IOutfit) => {
    setActiveOutfit(outfit);
    setSelectedColorState("");
    setSelectedVariant(null);
    setSelectedSizeState("");
    setSelectedAmount(1);
    setCurrentStep("color");
  }, []);

  const selectColor = useCallback(
    (color: string) => {
      if (!activeOutfit) return;
      const variant =
        (activeOutfit.variants ?? []).find((v) => v.color === color) ?? null;
      setSelectedColorState(color);
      setSelectedVariant(variant);
      setSelectedSizeState("");
      setSelectedAmount(1);
      setCurrentStep("size");
    },
    [activeOutfit],
  );

  const selectSize = useCallback((size: string) => {
    setSelectedSizeState(size);
    setSelectedAmount(1);
    setCurrentStep("amount");
  }, []);

  const commitSelection = useCallback(() => {
    const outfitId = activeOutfit?._id;
    if (
      !activeOutfit ||
      !outfitId ||
      !selectedVariant ||
      !selectedSize ||
      !Number.isSafeInteger(selectedAmount) ||
      selectedAmount < 1 ||
      selectedAmount > getMaxAmount()
    )
      return;

    const itemConfig = packageItem.items.find(
      (item) => item._id === outfitId,
    );

    const newSelection: PackageSelection = {
      outfitId,
      outfitReferenceID: activeOutfit.referenceID,
      outfitName: activeOutfit.name,
      variantId: selectedVariant._id!,
      color: selectedColor,
      size: selectedSize,
      quantity: selectedAmount,
      purchasePrice: Number(itemConfig?.purchasePackagePrice) || 0,
      rentalPrice: Number(itemConfig?.rentalPackagePrice) || 0,
      category: activeOutfit.category,
      branch: normalizeOutfitBranch(activeOutfit.branch),
      imageURL:
        typeof activeOutfit.imageURL === "string" ? activeOutfit.imageURL : "",
    };

    setSelections((prev) => {
      const existingIndex = prev.findIndex((selection) =>
        matchesSelection(selection, outfitId, selectedVariant, selectedSize),
      );
      if (existingIndex !== -1) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantity: updated[existingIndex].quantity + selectedAmount,
        };
        return updated;
      }
      return [...prev, newSelection];
    });

    setSelectedColorState("");
    setSelectedVariant(null);
    setSelectedSizeState("");
    setSelectedAmount(1);

    const newTotal = getOutfitCurrentQty(outfitId) + selectedAmount;
    const min = getMinQuantity(outfitId);

    if (newTotal >= min) {
      setActiveOutfit(null);
      setCurrentStep("outfit");
    } else {
      setCurrentStep("color");
    }
  }, [
    activeOutfit,
    selectedVariant,
    selectedSize,
    selectedAmount,
    getMaxAmount,
    selectedColor,
    getOutfitCurrentQty,
    getMinQuantity,
    packageItem,
  ]);

  const removeSelection = useCallback((index: number) => {
    setSelections((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const buildPackagePayload = useCallback(
    (target: PackageSelection[]): IPackageCartItem => ({
      packageId: packageItem._id ?? "",
      packageReferenceID: packageItem.referenceID,
      name: packageItem.name,
      imageURL: packageItem.imageURL,
      items: target.map((sel) => ({
        outfitId: sel.outfitId,
        outfitReferenceID: sel.outfitReferenceID,
        variantId: sel.variantId,
        size: sel.size,
        color: sel.color,
        quantity: sel.quantity,
        name: sel.outfitName,
        category: sel.category,
        branch: sel.branch,
        imageURL: sel.imageURL,
        price: sel.purchasePrice,
        rentalPrice: sel.rentalPrice,
      })),
      mode: packageItem.mode,
      purchaseTotal: target.reduce(
        (sum, sel) => sum + sel.purchasePrice * sel.quantity,
        0,
      ),
      rentalTotal: target.reduce(
        (sum, sel) => sum + sel.rentalPrice * sel.quantity,
        0,
      ),
    }),
    [packageItem],
  );

  const goBack = useCallback(() => {
    switch (currentStep) {
      case "color":
        setActiveOutfit(null);
        setSelectedColorState("");
        setSelectedVariant(null);
        setCurrentStep("outfit");
        break;
      case "size":
        setSelectedSizeState("");
        setSelectedAmount(1);
        setCurrentStep("color");
        break;
      case "amount":
        setSelectedSizeState("");
        setSelectedAmount(1);
        setCurrentStep("size");
        break;
    }
  }, [currentStep]);

  const goToOutfitStep = useCallback(() => {
    setActiveOutfit(null);
    setSelectedColorState("");
    setSelectedVariant(null);
    setSelectedSizeState("");
    setSelectedAmount(1);
    setCurrentStep("outfit");
  }, []);

  const value = useMemo<PackageContextValue>(
    () => ({
      currentStep,
      packageItem,
      outfits,
      activeOutfit,
      selectedColor,
      selectedVariant,
      selectedSize,
      selectedAmount,
      selections,
      selectOutfit,
      selectColor,
      selectSize,
      setSelectedAmount,
      commitSelection,
      removeSelection,
      goBack,
      goToOutfitStep,
      buildPackagePayload,
      getMinQuantity,
      getOutfitCurrentQty,
      getOutfitRemaining,
      isOutfitComplete,
      getAvailableStock,
      getMaxAmount,
    }),
    [
      currentStep,
      packageItem,
      outfits,
      activeOutfit,
      selectedColor,
      selectedVariant,
      selectedSize,
      selectedAmount,
      selections,
      selectOutfit,
      selectColor,
      selectSize,
      setSelectedAmount,
      commitSelection,
      removeSelection,
      goBack,
      goToOutfitStep,
      buildPackagePayload,
      getMinQuantity,
      getOutfitCurrentQty,
      getOutfitRemaining,
      isOutfitComplete,
      getAvailableStock,
      getMaxAmount,
    ],
  );

  return (
    <PackageContext.Provider value={value}>{children}</PackageContext.Provider>
  );
}

"use client";

import {Package as EmptyIcon} from "lucide-react";
import {EmptyState} from "@/components/ui/empty-state";
import Image from "next/image";
import Link from "next/link";
import {useState} from "react";
import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Trash2,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {getColorValue} from "@/features/admin-dashboard/inventory-tab/constants/constants";
import {
  buildOutfitPath,
  buildPackagePath,
} from "@/lib/reference-path";
import type {
  IPackageCartItem,
  PackageMode,
} from "@/features/user-dashboard/package/types/IPackageCartItem";
import type {Snapshot} from "../types/ISnapshot";
import {AlertDialogComponent} from "@/components/AlertDialog";
import {useAuth} from "@/features/auth/hooks/useAuth";
import {useNotification} from "@/components/ui/alert";
import {removeFromPackageCartService} from "@/features/user-dashboard/package/services/packageCartService";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {OutfitBranchBadge} from "@/features/reusable/OutfitBranchBadge";

const FALLBACK_IMAGE = "/assets/images/landing-page/suit.jpg";

type PackageCartItemProps = {
  pkg: IPackageCartItem;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

type PackageItemRowProps = {
  item: Snapshot;
  mode: PackageMode;
  /**
   * When set, only that price line is rendered; the checkout summary passes
   * the active checkout mode so it shows rent *or* purchase, never both.
   * When omitted (the cart card), both valid prices render.
   */
  priceMode?: "rent" | "purchase";
};

/**
 * One outfit inside a package. The snapshot stores the outfit's display data
 * (name, category, image, color) alongside size/quantity/prices at add-to-cart
 * time, so the row renders directly without extra fetching.
 *
 * The thumbnail and name link back to the outfit's detail page.
 */
export function PackageItemRow({item, mode, priceMode}: PackageItemRowProps) {
  const name = item.name;
  const imageSrc = item.imageURL || FALLBACK_IMAGE;
  const href =
    buildOutfitPath(item.outfitReferenceID) ||
    buildOutfitPath(item.outfitId) ||
    "/dashboard/browse";

  const rentalPrice = Number(item.rentalPrice) || 0;
  const wantsRent = priceMode ? priceMode === "rent" : mode !== "purchase";
  const wantsBuy = priceMode ? priceMode === "purchase" : mode !== "rental";
  const showRent = wantsRent && rentalPrice > 0;
  const showBuy = wantsBuy && item.price > 0;

  return (
    <div className="flex items-center gap-2.5">
      <Link
        href={href}
        title={`View ${name}`}
        className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-muted ring-1 ring-border/50"
      >
        <Image
          src={imageSrc}
          alt={name || "Outfit"}
          fill
          className="object-cover"
        />
      </Link>

      <div className="min-w-0 flex-1">
        <Link
          href={href}
          className="block truncate text-base font-semibold text-primary transition-colors hover:text-primary hover:underline"
        >
          {name}
        </Link>
        <OutfitBranchBadge branch={item.branch} className="mt-0.5" />
        <p className="mt-0.5 flex items-center gap-2 text-base leading-relaxed text-muted-foreground">
          <span>{item.size || "One Size"}</span>
          <span
            className="size-3 shrink-0 rounded-full border border-foreground/30"
            style={{
              backgroundColor: getColorValue(item.color),
              boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.12)",
            }}
            title={item.color}
            aria-label={`Color ${item.color}`}
          />
          <span>Qty {item.quantity}</span>
        </p>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-0.5 text-base font-medium text-foreground">
        {showRent ? (
          <span className="inline-flex items-center gap-1 text-secondary">
            <CalendarClock className="size-3" />₱{rentalPrice * item.quantity}
          </span>
        ) : null}
        {showBuy ? (
          <span className="inline-flex items-center gap-1 text-secondary">
            <CreditCard className="size-3" />₱{item.price * item.quantity}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function PackageCartItem({
  pkg,
  checked,
  onCheckedChange,
}: PackageCartItemProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const client = useQueryClient();
  const {user} = useAuth();
  const {notify} = useNotification();

  const deletePackageMutation = useMutation({
    mutationFn: removeFromPackageCartService,
    onSuccess: () => {
      client.invalidateQueries({queryKey: ["package"]});
      notify({
        title: "Package removed.",
        description: "Package removed successfully.",
        variant: "success",
      });
    },
  });

  const handleRemoveItem = async () => {
    setIsDeleting(true);
    try {
      await deletePackageMutation.mutateAsync({
        userId: user!._id!,
        packageId: pkg.packageId,
      });
    } catch (error) {
      console.error("Error removing package from cart:", error);
    } finally {
      setIsDeleting(false);
    }
  };

  const imageSrc = pkg.imageURL?.[0] || FALLBACK_IMAGE;
  const packageHref =
    buildPackagePath(pkg.packageReferenceID) || "/dashboard/browse";
  const modeLabel =
    pkg.mode === "rental"
      ? "Rent"
      : pkg.mode === "purchase"
        ? "Buy"
        : "Rent & Buy";
  const itemCount = pkg.items.length;
  const pieceCount = pkg.items.reduce((sum, item) => sum + item.quantity, 0);
  const canRent = pkg.mode !== "purchase";
  const canBuy = pkg.mode !== "rental";

  return (
    <div
      className={`group flex items-center gap-3 rounded-lg border p-3 transition-colors sm:gap-4 sm:p-4 ${checked ? "border-primary bg-background" : "border-border bg-background hover:border-border/80 hover:bg-muted/40"}`}
    >
      <Checkbox
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        className="mr-1 size-5 shrink-0 rounded-md border-2 border-muted-foreground/50 bg-background transition-colors hover:border-primary sm:mr-2"
      />
      <Link
        href={packageHref}
        title={`View ${pkg.name || "package"}`}
        className="relative h-20 w-20 flex-shrink-0 overflow-hidden rounded-lg bg-muted ring-1 ring-border/50 sm:h-24 sm:w-24"
      >
        <Image
          src={imageSrc}
          alt={pkg.name || "Package"}
          fill
          className="object-cover transition-transform duration-300 group-hover:scale-105"
        />
        <div className="absolute left-1.5 top-1.5 rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
          Package
        </div>
      </Link>

      <div className="min-w-0 flex-1">
        <h3 className="truncate font-semibold">
          <Link
            href={packageHref}
            className="transition-colors hover:text-primary hover:underline"
          >
            {pkg.name || "Package"}
          </Link>
        </h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span>{modeLabel}</span>
          <span>
            {itemCount} outfit{itemCount === 1 ? "" : "s"}
          </span>
          <span>
            {pieceCount} piece{pieceCount === 1 ? "" : "s"}
          </span>
        </p>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold sm:gap-x-4 sm:text-sm">
          {canRent && Number(pkg.rentalTotal ?? 0) > 0 && (
            <span className="inline-flex items-center gap-1.5 text-primary">
              <CalendarClock className="size-3.5" />₱
              {Number(pkg.rentalTotal ?? 0)}
            </span>
          )}
          {canBuy && Number(pkg.purchaseTotal ?? 0) > 0 && (
            <span className="inline-flex items-center gap-1.5 text-primary">
              <CreditCard className="size-3.5" />₱
              {Number(pkg.purchaseTotal ?? 0)}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setDetailsOpen((open) => !open)}
          aria-expanded={detailsOpen}
          className="mt-2 inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          {detailsOpen ? (
            <ChevronUp className="size-3.5" />
          ) : (
            <ChevronDown className="size-3.5" />
          )}
          {detailsOpen ? "Hide package details" : "View package details"}
        </button>

        {/* Package items: compact rows inside the card body, each linking
            back to its outfit detail page. */}
        {detailsOpen && (
          <div className="mt-3 space-y-2.5">
            {pkg.items.length > 0 ? (
              pkg.items.map((item) => (
                <PackageItemRow
                  key={`${item.outfitId}-${item.variantId}-${item.size}`}
                  item={item}
                  mode={pkg.mode}
                />
              ))
            ) : (
              <EmptyState icon={EmptyIcon} title="No items configured for this package" className="min-h-0 py-6" />
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <AlertDialogComponent
          action={handleRemoveItem}
          isLoading={isDeleting}
          title={`Remove ${pkg.name || "this package"} from cart?`}
          description="This will delete the package from your cart and refresh the list."
          actionLabel="Remove package"
        >
          <Button
            variant="ghost"
            size="sm"
            className="cursor-pointer ml-1 size-8 rounded-md p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-4" />
          </Button>
        </AlertDialogComponent>
      </div>
    </div>
  );
}

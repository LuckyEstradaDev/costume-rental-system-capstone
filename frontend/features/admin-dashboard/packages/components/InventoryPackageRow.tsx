"use client";

import Image from "next/image";
import {InventoryItemActions} from "../../inventory-tab/components/InventoryItemActions";
import {Badge} from "@/components/ui/badge";
import {TableCell, TableRow} from "@/components/ui/table";
import {formatCurrency} from "@/lib/formatters";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {useNotification} from "@/components/ui/alert";
import {deletePackageService} from "../services/PackageService";
import type {IPackage} from "../types/IPackage";

export function InventoryPackageRow({
  data,
  onEdit,
}: {
  data: IPackage;
  onEdit: (packageItem: IPackage) => void;
}) {
  const client = useQueryClient();
  const {notify} = useNotification();
  const imageUrl = data.imageURL?.[0] || "/assets/images/landing-page/suit.jpg";
  const modeLabel =
    data.mode === "rental"
      ? "Rental"
      : data.mode === "purchase"
        ? "Purchase"
        : "Rental + purchase";

  const deleteMutation = useMutation({
    mutationFn: deletePackageService,
    onSuccess: () => {
      client.invalidateQueries({queryKey: ["packages"]});
      notify({
        title: "Package deleted",
        description: "The package has been removed from inventory.",
        variant: "success",
      });
    },
    onError: () => {
      notify({
        title: "Delete failed",
        description: "Unable to delete package. Please try again.",
        variant: "error",
      });
    },
  });

  const handleDelete = async () => {
    if (!data._id) throw new Error("Package reference is required.");
    await deleteMutation.mutateAsync(data._id);
  };

  return (
    <TableRow className="text-foreground">
      <TableCell>
        <div className="flex min-w-52 items-center gap-3">
          <div className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-muted/30">
            <Image src={imageUrl} alt="" fill sizes="48px" className="object-contain" />
          </div>
          <span className="font-semibold text-primary">{data.name}</span>
        </div>
      </TableCell>
      <TableCell className="tabular-nums">{data.items?.length ?? 0}</TableCell>
      <TableCell className="text-right tabular-nums">{data.purchaseTotal != null && data.purchaseTotal > 0 ? formatCurrency(data.purchaseTotal) : "—"}</TableCell>
      <TableCell className="text-right tabular-nums">{data.rentalTotal != null && data.rentalTotal > 0 ? formatCurrency(data.rentalTotal) : "—"}</TableCell>
      <TableCell className="text-right">
        <InventoryItemActions name={data.name} itemType="package" onEdit={() => onEdit(data)} onDelete={handleDelete} />
      </TableCell>
    </TableRow>
  );
}

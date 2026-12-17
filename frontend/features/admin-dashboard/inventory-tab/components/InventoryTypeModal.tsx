"use client";

import {Package, Shirt} from "lucide-react";
import {Dialog} from "@/components/ui/dialog";
import {AdminChoiceCards} from "@/features/admin-dashboard/components/AdminChoiceCards";
import {
  AdminDialogBody,
  AdminDialogContent,
  AdminDialogHeader,
} from "@/features/admin-dashboard/components/AdminDialog";

export type InventoryItemType = "outfits" | "packages";

type InventoryTypeModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (type: InventoryItemType) => void;
};

const itemOptions = [
  {value: "outfits", label: "Outfit", icon: Shirt},
  {value: "packages", label: "Package", icon: Package},
] as const;

export function InventoryTypeModal({open, onOpenChange, onSelect}: InventoryTypeModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <AdminDialogContent width="md">
        <AdminDialogHeader
          title="What would you like to add?"
          description="Choose an item type to start adding it to your inventory."
        />
        <AdminDialogBody>
          <AdminChoiceCards options={itemOptions} onSelect={(item) => {
            onOpenChange(false);
            onSelect(item);
          }} />
        </AdminDialogBody>
      </AdminDialogContent>
    </Dialog>
  );
}

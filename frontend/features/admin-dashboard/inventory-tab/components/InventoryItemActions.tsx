"use client";

import {useRef, useState} from "react";
import {MoreHorizontal, Pencil, Shirt, Trash} from "lucide-react";
import {Dialog, DialogTrigger} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {AdminChoiceCards, type AdminChoiceOption} from "@/features/admin-dashboard/components/AdminChoiceCards";
import {AdminDialogBody, AdminDialogContent, AdminDialogFooter, AdminDialogHeader} from "@/features/admin-dashboard/components/AdminDialog";

type InventoryAction = "edit" | "damage" | "delete";

export function InventoryItemActions({name, itemType, onEdit, onViewDamage, onDelete}: {
  name: string;
  itemType: "outfit" | "package";
  onEdit: () => void;
  onViewDamage?: () => void;
  onDelete: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const opensDialog = useRef(false);
  const choices: AdminChoiceOption<InventoryAction>[] = [
    {value: "edit", label: `Edit ${itemType}`, icon: Pencil},
    ...(onViewDamage ? [{value: "damage" as const, label: "View damage reports", icon: Shirt}] : []),
    {value: "delete", label: `Delete ${itemType}`, icon: Trash},
  ];

  function changeOpen(value: boolean) {
    if (deleting) return;
    setOpen(value);
    setConfirmDelete(false);
    setError("");
  }

  async function removeItem() {
    if (deleting) return;
    setDeleting(true);
    setError("");
    try {
      await onDelete();
      setOpen(false);
      setConfirmDelete(false);
    } catch {
      setError(`Unable to delete this ${itemType}. Try again.`);
    } finally {
      setDeleting(false);
    }
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button type="button" variant="ghost" size="icon"
        aria-label={`Actions for ${name}`} className="size-9 text-muted-foreground hover:bg-muted hover:text-foreground">
        <MoreHorizontal className="size-4" />
      </Button>
    </DialogTrigger>
    <AdminDialogContent onCloseAutoFocus={(event) => {
      if (opensDialog.current) {
        event.preventDefault();
        opensDialog.current = false;
      }
    }}>
      <AdminDialogHeader title={confirmDelete ? `Delete this ${itemType}?` : `Manage ${itemType}`}
        description={confirmDelete ? `${name} will be permanently removed from inventory.` : name} />
      {!confirmDelete && <AdminDialogBody>
        <AdminChoiceCards options={choices} onSelect={(action) => {
          if (action === "delete") {
            setConfirmDelete(true);
            return;
          }
          opensDialog.current = true;
          changeOpen(false);
          if (action === "edit") onEdit();
          else onViewDamage?.();
        }} />
      </AdminDialogBody>}
      {confirmDelete && <>
        {error && <AdminDialogBody><p role="alert" className="text-sm text-destructive">{error}</p></AdminDialogBody>}
        <AdminDialogFooter>
          <Button type="button" variant="outline" disabled={deleting} onClick={() => {
            setConfirmDelete(false);
            setError("");
          }}>Back to choices</Button>
          <Button type="button" variant="destructive" loading={deleting} disabled={deleting}
            onClick={() => void removeItem()}>Delete {itemType}</Button>
        </AdminDialogFooter>
      </>}
    </AdminDialogContent>
  </Dialog>;
}

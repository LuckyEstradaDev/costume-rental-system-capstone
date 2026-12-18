"use client";

import {useId, useRef, useState} from "react";
import {Pencil, Shirt, Trash} from "lucide-react";
import {Dialog} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {DropdownMenuItem} from "@/components/ui/dropdown-menu";
import {AdminDialogBody, AdminDialogContent, AdminDialogFooter, AdminDialogHeader} from "@/features/admin-dashboard/components/AdminDialog";
import {CardDropdownMenu} from "./CardDropdownMenu";

export function InventoryItemActions({name, itemType, onEdit, onViewDamage, onDelete}: {
  name: string;
  itemType: "outfit" | "package";
  onEdit: () => void;
  onViewDamage?: () => void;
  onDelete: () => Promise<void>;
}) {
  const triggerId = useId();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const opensDialog = useRef(false);

  function changeOpen(open: boolean) {
    if (deleting) return;
    setConfirmDelete(open);
    setError("");
  }

  async function removeItem() {
    if (deleting) return;
    setDeleting(true);
    setError("");
    try {
      await onDelete();
      setConfirmDelete(false);
    } catch {
      setError(`Unable to delete this ${itemType}. Try again.`);
    } finally {
      setDeleting(false);
    }
  }

  return <>
    <CardDropdownMenu label={`Actions for ${name}`} triggerId={triggerId} modal={false}
      onCloseAutoFocus={(event) => {
        if (opensDialog.current) event.preventDefault();
        opensDialog.current = false;
      }}>
      <DropdownMenuItem onSelect={() => {
        opensDialog.current = true;
        onEdit();
      }}>
        <Pencil aria-hidden /> Edit {itemType}
      </DropdownMenuItem>
      {onViewDamage && <DropdownMenuItem onSelect={() => {
        opensDialog.current = true;
        onViewDamage();
      }}>
        <Shirt aria-hidden /> View damage reports
      </DropdownMenuItem>}
      <DropdownMenuItem variant="destructive" onSelect={() => {
        opensDialog.current = true;
        changeOpen(true);
      }}>
        <Trash aria-hidden /> Delete {itemType}
      </DropdownMenuItem>
    </CardDropdownMenu>
    <Dialog open={confirmDelete} onOpenChange={changeOpen}>
      <AdminDialogContent onCloseAutoFocus={(event) => {
        event.preventDefault();
        document.getElementById(triggerId)?.focus();
      }}>
        <AdminDialogHeader title={`Delete this ${itemType}?`}
          description={`${name} will be permanently removed from inventory.`} />
        {error && <AdminDialogBody><p role="alert" className="text-sm text-destructive">{error}</p></AdminDialogBody>}
        <AdminDialogFooter>
          <Button type="button" variant="outline" disabled={deleting} onClick={() => changeOpen(false)}>Cancel</Button>
          <Button type="button" variant="destructive" loading={deleting} disabled={deleting}
            onClick={() => void removeItem()}>Delete {itemType}</Button>
        </AdminDialogFooter>
      </AdminDialogContent>
    </Dialog>
  </>;
}

"use client";

import {useId, useState} from "react";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {AlertDialogComponent} from "@/components/AlertDialog";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {updateAdminOrderStatusService} from "@/features/admin-dashboard/orders-tab/services/adminOrderService";
import {damageError, refreshDamage} from "./damageApi";

export function CancelDamagedReservation({orderId, savedReason}: {orderId: string; savedReason?: string}) {
  const client = useQueryClient();
  const reasonId = useId();
  const [reason, setReason] = useState(savedReason ?? "");
  const mutation = useMutation({
    mutationFn: () => updateAdminOrderStatusService({orderId, status: "cancelled", reason: reason.trim()}),
    onSuccess: () => refreshDamage(client),
  });
  return <div className="space-y-2">
    <p className="text-sm text-destructive">A reserved garment was damaged and there was no spare. Cancel the reservation and record the reason.</p>
    <AlertDialogComponent title="Cancel damaged reservation?"
      description="This cancels the reservation and releases the unaffected copies back to stock."
      actionLabel="Cancel reservation" actionDisabled={!reason.trim()} isLoading={mutation.isPending}
      action={async () => {await mutation.mutateAsync();}}
      content={<div className="space-y-2">
        <label htmlFor={reasonId}>Cancellation reason</label>
        <Textarea id={reasonId} maxLength={1000} value={reason} readOnly={Boolean(savedReason)}
          onChange={(event) => setReason(event.target.value)} />
        {mutation.isError && <p role="alert" className="text-destructive">{damageError(mutation.error)}</p>}
      </div>}>
      <Button type="button" variant="destructive">Cancel reservation</Button>
    </AlertDialogComponent>
  </div>;
}

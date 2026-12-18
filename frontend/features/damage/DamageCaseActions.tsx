"use client";

import {useState} from "react";
import {Banknote, CreditCard} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Dialog, DialogTrigger} from "@/components/ui/dialog";
import {AdminChoiceCards} from "@/features/admin-dashboard/components/AdminChoiceCards";
import {AdminDialogBody, AdminDialogContent, AdminDialogFooter, AdminDialogHeader} from "@/features/admin-dashboard/components/AdminDialog";
import {formatCurrency} from "@/lib/formatters";
import {damageError} from "./damageApi";

export type DamageCaseAction = "retry" | "prepare" | "confirm" | "checkout";
export type DamagePaymentTarget = {id: string; balanceCents: number; revision?: number};

export function DamageCaseActions({payer, retry, busy, onAction}: {
  payer?: DamagePaymentTarget;
  retry?: DamagePaymentTarget;
  busy: boolean;
  onAction: (target: DamagePaymentTarget, action: DamageCaseAction) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [cash, setCash] = useState<DamagePaymentTarget>();
  const [error, setError] = useState<string>();
  if (!open && !payer && !retry) return null;

  const amount = formatCurrency((payer?.balanceCents ?? 0) / 100);
  const staleCash = cash?.balanceCents !== payer?.balanceCents || cash?.id !== payer?.id || cash?.revision !== payer?.revision;
  const execute = async (target: DamagePaymentTarget, action: DamageCaseAction) => {
    setError(undefined);
    try {
      await onAction(target, action);
      if (action === "prepare") setCash(target);
      if (action === "confirm" || action === "retry") {
        setCash(undefined);
        setOpen(false);
      }
    } catch (cause) {
      setError(damageError(cause));
    }
  };
  return <Dialog open={open} onOpenChange={(value) => {
    if (busy) return;
    setOpen(value);
    setCash(undefined);
    setError(undefined);
  }}>
    <DialogTrigger asChild><Button type="button">Manage case</Button></DialogTrigger>
    <AdminDialogContent width="md" showCloseButton={!busy}>
      <AdminDialogHeader title={cash ? "Record cash payment" : "Manage damage case"}
        description={cash ? staleCash ? "The balance changed. Go back and review the order."
          : `Confirm you received ${amount} in cash for the order’s outstanding penalties.` : undefined} />
      <AdminDialogBody className="space-y-3">
        {!cash && payer && <>
          <p className="flex justify-between font-semibold text-primary"><span>Order balance due</span><span>{amount}</span></p>
          <AdminChoiceCards bareIcons options={[
            {value: "prepare", label: "Record cash payment", icon: Banknote},
            {value: "checkout", label: "Generate PayMongo payment", icon: CreditCard},
          ]} disabled={busy} onSelect={(action) => void execute(payer, action)} />
        </>}
        {!cash && retry && <Button disabled={busy} onClick={() => void execute(retry, "retry")}>Retry placing copy on hold</Button>}
        {!cash && !payer && !retry && <p className="text-sm">No outstanding payment.</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </AdminDialogBody>
      {cash && <AdminDialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={() => {
          setCash(undefined);
          setError(undefined);
        }}>Back</Button>
        <Button type="button" loading={busy} disabled={staleCash}
          onClick={() => void execute(cash, "confirm")}>Record cash payment</Button>
      </AdminDialogFooter>}
    </AdminDialogContent>
  </Dialog>;
}

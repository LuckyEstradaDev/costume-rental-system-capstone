"use client";

import {useEffect, useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {DamagePaymentBadge} from "./DamageStatusBadges";
import {Banknote, CreditCard, PackageCheck, ShieldAlert, Trash2} from "lucide-react";
import {Checkbox} from "@/components/ui/checkbox";
import {Button} from "@/components/ui/button";
import {Dialog, DialogTrigger} from "@/components/ui/dialog";
import {AdminChoiceCards, type AdminChoiceOption} from "@/features/admin-dashboard/components/AdminChoiceCards";
import {
  AdminDialogBody,
  AdminDialogContent,
  AdminDialogFooter,
  AdminDialogHeader,
} from "@/features/admin-dashboard/components/AdminDialog";
import {formatCurrency} from "@/lib/formatters";
import {damageTotals, damageError, type DamageCase} from "./damageApi";

export type DamageCaseAction = "retry" | "repaired" | "retired" | "prepare" | "confirm" | "checkout";

type VisibleAction = Exclude<DamageCaseAction, "prepare">;
type PaymentAction = "confirm" | "checkout";

const choices = {
  retry: {value: "retry", label: "Retry placing copy on hold", icon: ShieldAlert},
  repaired: {value: "repaired", label: "Return repaired copy to stock", icon: PackageCheck},
  retired: {value: "retired", label: "Retire damaged copy", icon: Trash2},
  confirm: {value: "confirm", label: "Record cash payment", icon: Banknote},
  checkout: {value: "checkout", label: "Generate PayMongo payment", icon: CreditCard},
} satisfies Record<VisibleAction, AdminChoiceOption<VisibleAction>>;

function availableActions(entry: DamageCase) {
  const actions: VisibleAction[] = [];
  if (entry.source === "inventory" && entry.condition === "processing") actions.push("retry");
  if (entry.condition === "held" || entry.condition === "repairing") actions.push("repaired");
  if (entry.condition === "held") actions.push("retired");

  return actions;
}

function confirmationText(action: VisibleAction) {
  switch (action) {
    case "repaired":
      return "Confirm you inspected the repaired garment. One copy will return to available stock.";
    case "retired":
      return "This permanently retires one damaged copy and keeps the damage case and payment history.";
    default:
      return undefined;
  }
}

function isManaged(entry: DamageCase) {
  return (entry.condition === "repaired" || entry.condition === "retired") && entry.balanceCents === 0;
}

export function DamageCaseActions({entries, paymentEntries, busy, onAction, onInventory}: {
  paymentEntries: DamageCase[];
  onInventory: (updates: {entry: DamageCase; condition: "repaired" | "retired"}[]) => Promise<void>;
  entries: DamageCase[];
  busy: boolean;
  onAction: (entry: DamageCase, action: DamageCaseAction) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [payment, setPayment] = useState<{action: PaymentAction; due: number; caseIds: string} | null>(null);
  const {due} = damageTotals(paymentEntries);
  const unpaid = paymentEntries.filter((item) => item.balanceCents > 0);
  const payer = unpaid[0];
  const caseIds = JSON.stringify(unpaid.map(({id}) => id).sort());
  const paymentChanged = Boolean(payment && (payment.due !== due || payment.caseIds !== caseIds));
  const otherCaseOnly = entries.length === 1 && unpaid.length === 1 && entries[0]?.id !== payer?.id;
  const paymentNotice = otherCaseOnly ? (
    <p className="rounded-lg bg-muted px-3 py-2 text-sm">
      The selected case has no balance due. This payment will mark {payer?.referenceID} on the same order as paid.
    </p>
  ) : unpaid.length > 1 ? (
    <div className="space-y-1 rounded-lg bg-muted px-3 py-2 text-sm">
      <p className="font-semibold text-primary">This payment covers {unpaid.length} damage cases.</p>
      <p>Once payment is confirmed, all these cases on order {payer?.orderReference} will be marked as paid, including cases you didn’t select.</p>
      <p className="break-words text-muted-foreground">{unpaid.map((item) => item.referenceID).join(", ")}</p>
    </div>
  ) : payer && (
    <p className="rounded-lg bg-muted px-3 py-2 text-sm">
      This payment covers damage case <strong>{payer.referenceID}</strong>.
    </p>
  );
  const canPay = due > 0 && payer && !paymentEntries.some((item) => item.condition === "processing");
  const [bulk, setBulk] = useState<"repaired" | "retired" | null>(null);
  const [included, setIncluded] = useState<string[]>([]);
  const eligible = bulk ? entries.filter((item) => availableActions(item).includes(bulk)) : [];
  const targets = eligible.filter((item) => included.includes(item.id));
  const multiple = entries.length > 1;
  const entry = multiple ? undefined : entries[0];
  const stockChoices = (["repaired", "retired"] as const).flatMap((condition) => {
    const count = entries.filter((item) => availableActions(item).includes(condition)).length;
    const label = condition === "repaired" ? "Return to stock" : "Retire";
    return count ? [{...choices[condition], label: `${label} (${count})`}] : [];
  });
  const [selected, setSelected] = useState<VisibleAction | null>(null);
  const [error, setError] = useState<string>();
  const client = useQueryClient();
  const [waitingForPayment, setWaitingForPayment] = useState(false);
  useEffect(() => {
    if (!open || !waitingForPayment || due <= 0) return;
    const refresh = () => {
      if (!document.hidden) void client.invalidateQueries({queryKey: ["damage"]}, {cancelRefetch: false});
    };
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [client, open, waitingForPayment, due]);
  const actions = entry ? availableActions(entry) : [];
  const selectedChoice = selected ? choices[selected] : undefined;
  if (!open && !stockChoices.length && !actions.length && !canPay) return null;

  const changeOpen = (value: boolean) => {
    if (busy) return;
    setOpen(value);
    setPayment(null);
    setBulk(null);
    setSelected(null);
    setError(undefined);
  };

  const execute = async (action: VisibleAction) => {
    const isPayment = action === "confirm" || action === "checkout";
    const target = isPayment && payer ? {...payer, balanceCents: due} : entry;
    if (busy || !target || (isPayment && (!canPay || paymentChanged || payment?.action !== action))) return;
    setError(undefined);
    try {
      if (action === "confirm") await onAction(target, "prepare");
      await onAction(target, action);
      setPayment(null);
      setWaitingForPayment(action === "checkout");
      if (!isPayment) {
        setOpen(false);
      }
      setSelected(null);
    } catch (cause) {
      setError(damageError(cause));
    }
  };

  const paymentActions = canPay && (
    <AdminChoiceCards bareIcons options={[choices.confirm, choices.checkout]} disabled={busy}
      onSelect={(action) => {
        setPayment({action, due, caseIds});
        setError(undefined);
      }} />
  );

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild><Button type="button">Manage case</Button></DialogTrigger>
      <AdminDialogContent width="md">
        {payment ? <>
          <AdminDialogHeader title={payment.action === "confirm" ? "Confirm cash payment" : "Confirm PayMongo payment"}
            description={paymentChanged ? "The balance or damage cases changed. Go back and review the payment."
              : payment.action === "confirm" ? "Confirm you received the full amount in cash."
              : "Confirm to open PayMongo checkout for the full amount."} />
          <AdminDialogBody className="space-y-3">
            <p className="flex justify-between gap-4 font-semibold text-primary">
              <span>Order balance due</span><span className="tabular-nums">{formatCurrency(due / 100)}</span>
            </p>
            {paymentNotice}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </AdminDialogBody>
          <AdminDialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => {
              setPayment(null);
              setError(undefined);
            }}>Back</Button>
            <Button type="button" loading={busy} disabled={!canPay || paymentChanged}
              onClick={() => void execute(payment.action)}>{choices[payment.action].label}</Button>
          </AdminDialogFooter>
        </> : bulk ? <>
          <AdminDialogHeader title={bulk === "retired" ? "Retire damaged copies" : "Return repaired copies to stock"}
            description={bulk === "retired" ? "Selected garments will be permanently retired." : "Confirm the selected garments have been repaired and inspected."} />
          <AdminDialogBody className="space-y-3">
            {eligible.map((item) => (
              <label key={item.id} className="flex items-center gap-3">
                <Checkbox disabled={busy} checked={included.includes(item.id)}
                  onCheckedChange={(checked) => setIncluded((ids) => checked === true
                    ? [...ids, item.id] : ids.filter((id) => id !== item.id))} />
                <span>{item.outfitName} / {item.color} / {item.size}
                  <span className="block text-xs text-muted-foreground">{item.referenceID}</span>
                </span>
              </label>
            ))}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </AdminDialogBody>
          <AdminDialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => {
              setBulk(null);
              setError(undefined);
            }}>Back</Button>
            <Button type="button" variant={bulk === "retired" ? "destructive" : "default"}
              disabled={!targets.length || busy} loading={busy} onClick={async () => {
                setError(undefined);
                try {
                  await onInventory(targets.map((item) => ({entry: item, condition: bulk})));
                  setBulk(null);
                } catch (cause) {
                  setError(damageError(cause));
                }
              }}>{bulk === "retired" ? "Retire" : "Return to stock"} ({targets.length})</Button>
          </AdminDialogFooter>
        </> : !entry ? <>
          <AdminDialogHeader title="Manage damage case" />
          <AdminDialogBody className="space-y-3">
            {paymentActions}
            {stockChoices.length > 0 && (
              <AdminChoiceCards bareIcons options={stockChoices} disabled={busy}
                onSelect={(condition) => {
                  setIncluded(entries.filter((item) => availableActions(item).includes(condition)).map((item) => item.id));
                  setBulk(condition);
                  setError(undefined);
                }} />
            )}
            {!stockChoices.length && !canPay && <p className="text-sm">
              {entries.every(isManaged) ? "All cases are managed." : "Inspection is still processing."}
            </p>}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </AdminDialogBody>
        </> : <>
        <AdminDialogHeader
          title={selectedChoice?.label ?? "Manage damage case"}
          description={selected ? confirmationText(selected) : entry.referenceID}
        />
        {(!selected || error) && (
          <AdminDialogBody className="space-y-3">
            {!selected && paymentActions}
            {!selected && !actions.length && !canPay && <p className="text-sm">
              {isManaged(entry) ? "This case is managed." : "This case is still processing."}
            </p>}
            {!selected && entry.paidVia && <DamagePaymentBadge entry={entry} />}
            {!selected && actions.length > 0 && <AdminChoiceCards bareIcons options={actions.map((action) => choices[action])} disabled={busy}
              onSelect={(action) => {
                if (confirmationText(action)) {
                  setSelected(action);
                  setError(undefined);
                } else {
                  void execute(action);
                }
              }} />}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </AdminDialogBody>
        )}
        {selected && selectedChoice && (
          <AdminDialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => {
              setSelected(null);
              setError(undefined);
            }}>Back</Button>
            <Button type="button" variant={selected === "retired" ? "destructive" : "default"}
              loading={busy} disabled={!actions.includes(selected)} onClick={() => void execute(selected)}>
              {selectedChoice.label}
            </Button>
          </AdminDialogFooter>
        )}
        </>}
      </AdminDialogContent>
    </Dialog>
  );
}

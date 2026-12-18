import {Dialog} from "@/components/ui/dialog";
import {
  AdminDialogBody,
  AdminDialogContent,
  AdminDialogFooter,
  AdminDialogHeader,
} from "@/features/admin-dashboard/components/AdminDialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import type {LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import type {DepositInput, ISecurityDeposit} from "../types/ISecurityDeposit";
import {useState} from "react";
import {GOVERNMENT_ID_TYPES, TYPE_OPTIONS} from "../constants";

export default function SecurityDepositModal({
  deposit,
  isSaving,
  isSecurityDepositDialogOpen,
  setIsSecurityDepositDialogOpen,
  handleSecurityDepositSubmit,
}: {
  deposit?: ISecurityDeposit;
  isSaving: boolean;
  isSecurityDepositDialogOpen: boolean;
  setIsSecurityDepositDialogOpen: (open: boolean) => void;
  handleSecurityDepositSubmit: (securityDepositData: DepositInput) => void;
}) {
  const [securityDepositData, setSecurityDepositData] = useState<DepositInput>(
    !deposit || deposit.type === "Cash"
      ? {type: "Cash", amount: deposit?.amount ?? ""}
      : {
          type: "Government ID",
          IDType: deposit.type === "Government ID" && GOVERNMENT_ID_TYPES.includes(deposit.IDType)
            ? deposit.IDType
            : "",
        },
  );

  const handleTypeChange = (type: DepositInput["type"]) => {
    if (type === securityDepositData.type) return;
    setSecurityDepositData(type === "Cash" ? {type, amount: ""} : {type, IDType: ""});
  };

  return (
    <Dialog
      open={isSecurityDepositDialogOpen}
      onOpenChange={setIsSecurityDepositDialogOpen}
    >
      <AdminDialogContent width="md">
        <AdminDialogHeader
          title="Security deposit"
          description="Record the security deposit for this rental."
        />

        <AdminDialogBody className="space-y-4 sm:space-y-5">
          <div className="space-y-2">
            <Label>Deposit type</Label>

            <div className="grid grid-cols-2 gap-2">
              {TYPE_OPTIONS.map((option) => {
                const isSelected = securityDepositData.type === option.value;

                return (
                  <ToggleCard
                    key={option.value}
                    icon={option.icon}
                    label={option.label}
                    description={option.description}
                    selected={isSelected}
                    onClick={() => handleTypeChange(option.value)}
                  />
                );
              })}
            </div>
          </div>

          {securityDepositData.type === "Cash" ? (
            <div className="space-y-2">
              <Label htmlFor="deposit-amount">Cash amount</Label>
              <Input
                id="deposit-amount"
                type="number"
                min="0"
                step="0.01"
                placeholder="Enter deposit amount"
                onChange={(e) =>
                  setSecurityDepositData((prev) => {
                    if (prev.type === "Cash") {
                      return {...prev, amount: e.target.value};
                    }
                    return prev;
                  })
                }
                value={securityDepositData.amount ?? ""}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="id-type">ID type</Label>
              <Select
                value={securityDepositData.IDType}
                onValueChange={(IDType) => setSecurityDepositData({type: "Government ID", IDType})}
              >
                <SelectTrigger id="id-type" className="w-full">
                  <SelectValue placeholder="Select a government ID" />
                </SelectTrigger>
                <SelectContent>
                  {GOVERNMENT_ID_TYPES.map((idType) => (
                    <SelectItem key={idType} value={idType}>{idType}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

        </AdminDialogBody>

        <AdminDialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setIsSecurityDepositDialogOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={isSaving || (securityDepositData.type === "Cash"
              ? String(securityDepositData.amount).trim() === "" : !securityDepositData.IDType.trim())}
            onClick={() => handleSecurityDepositSubmit(securityDepositData)}
          >
            {deposit ? "Update deposit" : "Save deposit"}
          </Button>
        </AdminDialogFooter>
      </AdminDialogContent>
    </Dialog>
  );
}

type ToggleCardProps = {
  icon: LucideIcon;
  label: string;
  description: string;
  selected: boolean;
  onClick: () => void;
};

function ToggleCard({
  icon: Icon,
  label,
  description,
  selected,
  onClick,
}: ToggleCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        selected
          ? "border-primary bg-muted ring-1 ring-primary/40"
          : "border-border bg-background hover:border-primary/40 hover:bg-muted",
      )}
    >
      <div className="grid size-9 place-items-center rounded-full bg-muted">
        <Icon
          className={cn(
            "size-4.5",
            selected ? "text-primary" : "text-muted-foreground",
          )}
        />
      </div>
      <span className="text-base font-semibold leading-relaxed text-foreground">
        {label}
      </span>
      <span className="text-base leading-relaxed text-muted-foreground">
        {description}
      </span>
    </button>
  );
}

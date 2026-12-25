import {
  Banknote,
  Landmark,
  type LucideIcon,
} from "lucide-react";
import type {DepositInput} from "./types/ISecurityDeposit";

export type DepositTypeOption = {
  value: DepositInput["type"];
  label: string;
  description: string;
  icon: LucideIcon;
};

export const TYPE_OPTIONS: DepositTypeOption[] = [
  {
    value: "Cash",
    label: "Cash",
    description: "Cash deposit",
    icon: Banknote,
  },
  {
    value: "Government ID",
    label: "Government ID",
    description: "Valid, unexpired ID",
    icon: Landmark,
  },
];

export const GOVERNMENT_ID_TYPES = [
  "Voter's ID",
  "National ID (PhilSys)",
  "Postal ID (PHLPost)",
  "Driver's License",
  "PRC ID",
  "Pag-IBIG Loyalty Card Plus",
  "UMID",
  "SSS ID",
];

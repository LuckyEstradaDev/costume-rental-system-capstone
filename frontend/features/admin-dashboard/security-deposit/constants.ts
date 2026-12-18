import {
  Banknote,
  FileText,
  IdCard,
  Landmark,
  type LucideIcon,
} from "lucide-react";

export type DepositTypeOption = {
  value: "Cash" | "Government ID" | "Non-Government ID" | "Other";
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
    description: "License / Passport",
    icon: Landmark,
  },
  {
    value: "Non-Government ID",
    label: "Non-Government ID",
    description: "School / Company ID",
    icon: IdCard,
  },
  {
    value: "Other",
    label: "Other",
    description: "Other valid ID",
    icon: FileText,
  },
];

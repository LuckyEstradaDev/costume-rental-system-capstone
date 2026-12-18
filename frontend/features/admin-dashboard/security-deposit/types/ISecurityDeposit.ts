type SecurityDepositBase = {
  _id?: string;
  depositId?: string;
  status: "Pending" | "Held" | "Returned" | "Forfeited" | "Applied";
  verificationStatus?: "Pending" | "Verified" | "Rejected";
  dateSurrendered?: Date;
  dateReturned?: Date;
  createdAt?: Date;
  updatedAt?: Date;
};

export type ISecurityDeposit = SecurityDepositBase &
  (
    | {
        type: "Cash";
        amount: string | number;
        originalAmount?: number;
        appliedAmount?: number;
        returnedAmount?: number;
        IDType?: never;
      }
    | {
        type: "Government ID" | "Non-Government ID" | "Other";
        amount?: never;
        IDType: string;
      }
  );

export type DepositInput =
  | {type: "Cash"; amount: string | number}
  | {type: Exclude<ISecurityDeposit["type"], "Cash">; IDType: string};

export function canEditDeposit(deposit: ISecurityDeposit) {
  return deposit.status === "Held" && !deposit.dateReturned &&
    (deposit.type !== "Cash" || (!(deposit.appliedAmount ?? 0) && !(deposit.returnedAmount ?? 0)));
}

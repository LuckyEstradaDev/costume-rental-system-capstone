import type {ISecurityDeposit} from "../interfaces/ISecurityDeposit.js";

type RentalDeposits = {
  securityDeposit?: ISecurityDeposit | null;
  additionalSecurityDeposits?: readonly ISecurityDeposit[] | null;
};

export function rentalDeposits(rent: RentalDeposits) {
  return [
    ...(rent.securityDeposit ? [{id: "primary", path: "securityDeposit", deposit: rent.securityDeposit}] : []),
    ...(rent.additionalSecurityDeposits ?? []).flatMap((deposit, index) =>
      deposit.depositId ? [{id: deposit.depositId, path: `additionalSecurityDeposits.${index}`, deposit}] : []),
  ];
}

export function depositsInCustody(rent: Parameters<typeof rentalDeposits>[0]) {
  return rentalDeposits(rent).filter(({deposit}) => !deposit.dateReturned &&
    (deposit.status === "Held" || (deposit.status === "Applied" && deposit.type === "Cash" &&
      (deposit.amount ?? 0) > 0 && !(deposit.returnedAmount ?? 0))));
}

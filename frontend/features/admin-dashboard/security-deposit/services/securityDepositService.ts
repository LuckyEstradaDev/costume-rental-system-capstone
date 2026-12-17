import {api} from "@/lib/axios";
import type {DepositInput} from "../types/ISecurityDeposit";

export const updateRentSecurityDepositService = async ({
  id, depositId, addDeposit, securityDepositData,
}: {
  id: string;
  depositId?: string;
  addDeposit: boolean;
  securityDepositData: DepositInput;
}) => {
  await api.patch(`/api/rents/${id}`, {
    depositId, addDeposit,
    updateData: {securityDeposit: securityDepositData},
  });
};

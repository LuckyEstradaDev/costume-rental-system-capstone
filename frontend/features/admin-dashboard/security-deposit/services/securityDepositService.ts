import {api} from "@/lib/axios";
import type {DepositInput} from "../types/ISecurityDeposit";

export const updateRentSecurityDepositService = async ({
  id, depositId, securityDepositData,
}: {
  id: string;
  depositId?: string;
  securityDepositData: DepositInput;
}) => {
  await api.patch(`/api/rents/${id}`, {
    depositId,
    updateData: {securityDeposit: securityDepositData},
  });
};

import type {Types} from "mongoose";

export interface ISecurityDeposit {
  _id?: Types.ObjectId;
  depositId?: string | null;
  type: "Cash" | "Government ID" | "Non-Government ID" | "Other";
  IDType?: string | null;
  status: "Pending" | "Held" | "Returned" | "Forfeited" | "Applied";
  verificationStatus?: "Pending" | "Verified" | "Rejected" | null;
  amount?: number | null; //only available for Cash type
  originalAmount?: number | null;
  appliedAmount?: number | null;
  returnedAmount?: number | null;
  dateSurrendered?: Date | null;
  dateReturned?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

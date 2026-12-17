import type {Types} from "mongoose";
import type {Snapshot} from "./ISnapshot.js";
import type {IPayment} from "./IPayment.js";
import type {ISecurityDeposit} from "./ISecurityDeposit.js";
import type {IUserAddressInterface} from "./IUser.js";

export type RentStatus =
  | "pending"
  | "reserved"
  | "ready"
  | "active"
  | "overdue"
  | "returned"
  | "cancelled";

export interface IRent {
  _id?: Types.ObjectId;
  referenceID?: string;
  userID: Types.ObjectId;

  type: "rent";

  // match Order.items structure for consistency
  items: Snapshot[];
  rentalPenaltyPolicy?: boolean;

  rentalDays: number;
  eventDate?: Date;
  pickupTime?: Date;
  returnTime?: Date;
  duedate?: Date;

  // financial tracking (important addition)
  totalAmount: number;

  status: RentStatus;

  readyAt?: Date;

  refundRequested?: boolean;
  cancelledAt?: Date;
  cancelledFrom?: RentStatus;

  notes?: string;

  overdueNotified?: boolean;
  nearOverdueNotified?: boolean;

  paymentID?: Types.ObjectId;

  securityDeposit?: ISecurityDeposit;
  additionalSecurityDeposits?: ISecurityDeposit[];
  depositRevision?: string;

  isPackage: boolean;

  address?: IUserAddressInterface;

  createdAt?: Date;
  updatedAt?: Date;
}

export type INewRent = IRent & {payment?: IPayment};

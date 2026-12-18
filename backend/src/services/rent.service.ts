import {Types} from "mongoose";
import type {IPackageCart} from "../interfaces/IPackageCart.js";
import type {IPayment} from "../interfaces/IPayment.js";
import type {IRent} from "../interfaces/IRent.js";
import type {IUserAddressInterface} from "../interfaces/IUser.js";
import {RentRepository} from "../repositories/RentRepository.js";
import {PaymentRepository} from "../repositories/PaymentRepository.js";
import {NotificationRepository} from "../repositories/NotificationRepository.js";
import {notificationBuilder} from "../utils/notificationBuilder.js";
import {HTTPError} from "../utils/HttpError.js";
import {rentalDeposits} from "../utils/rentalDeposits.js";
import type {ISecurityDeposit} from "../interfaces/ISecurityDeposit.js";
import {normalizeNotes} from "../utils/notes.js";
import {validateCheckoutPackages, validateRentalOutfits} from "./checkoutAvailability.service.js";

let rentRepo = new RentRepository();
const paymentRepo = new PaymentRepository();
const notifRepo = new NotificationRepository();

const GOVERNMENT_ID_TYPES = [
  "Voter's ID",
  "National ID (PhilSys)",
  "Postal ID (PHLPost)",
  "Driver's License",
  "PRC ID",
  "Pag-IBIG Loyalty Card Plus",
  "UMID",
  "SSS ID",
];

// Customers pick an event date; the outfit is due back this many days after it.
export const RENTAL_RETURN_WINDOW_DAYS = 5;

const computeDueDate = (eventDate?: Date, rentalDays?: number) => {
  if (!eventDate) {
    return undefined;
  }

  const dueDate = new Date(eventDate);
  dueDate.setDate(
    dueDate.getDate() + (rentalDays ?? RENTAL_RETURN_WINDOW_DAYS),
  );

  return dueDate;
};

const shopDate = new Intl.DateTimeFormat("en-PH", {timeZone: "Asia/Manila", dateStyle: "short"});

function validateReservationDate(payment: IPayment, eventDate?: Date) {
  if (!payment?.reservation?.requested) return;
  const date = eventDate ? new Date(eventDate) : undefined;
  if (!date || !Number.isFinite(date.getTime())) {
    throw new HTTPError("Select a valid event date for the reservation.", 400);
  }
  if (shopDate.format(date) === shopDate.format(new Date())) {
    throw new HTTPError("Same-day reservations are unavailable because staff need time to prepare the outfit. You can still pay in full.", 400);
  }
}

export const createRentService = async (data: IRent, paymentData: IPayment) => {
  validateReservationDate(paymentData, data.eventDate);
  const items = await validateRentalOutfits(data.items);
  const rentalDays = data.rentalDays ?? RENTAL_RETURN_WINDOW_DAYS;
  const dueDate = data.duedate ?? computeDueDate(data.eventDate, rentalDays);
  const notes = normalizeNotes(data.notes);

  const rentData: IRent = {
    ...data,
    items,
    totalAmount: items.reduce((sum, item) => sum + (item.damageRentalCreditCents ?? 0) * item.quantity, 0) / 100,
    rentalPenaltyPolicy: true,
    rentalDays,
    ...(dueDate ? {duedate: dueDate} : {}),
    ...(notes ? {notes} : {}),
  };

  return rentRepo.createRent(rentData, paymentData);
};

export const getAllRentsService = async () => {
  return rentRepo.getAllRents();
};

export const getRentsByUserID = async (id: string) => {
  return rentRepo.getRentByUserId(id);
};

export async function saveRentalDeposit(
  id: string, input: unknown, depositId = "primary",
) {
  const rent = await rentRepo.getById(id);
  if (!rent) throw new HTTPError("Rent not found.", 404);
  if (!["ready", "active", "overdue"].includes(rent.status)) {
    throw new HTTPError("Deposits can be recorded for ready, active or overdue rentals.", 409);
  }
  const deposits = rentalDeposits(rent);
  const existing = deposits.find(({id}) => id === depositId);
  if (!existing && (deposits.length || depositId !== "primary")) {
    throw new HTTPError("Deposit not found for this rental.", 404);
  }
  if (!deposits.length && rent.status !== "ready") {
    throw new HTTPError("Record the first deposit when the rental is ready for pickup.", 409);
  }
  if (existing && (existing.deposit.status !== "Held" || (existing.deposit.appliedAmount ?? 0) > 0 ||
      (existing.deposit.returnedAmount ?? 0) > 0 || existing.deposit.dateReturned)) {
    throw new HTTPError("Only an unused held deposit can be edited.", 409);
  }
  if (!input || typeof input !== "object" || !("type" in input)) {
    throw new HTTPError("Select a deposit type.", 400);
  }

  const now = new Date();
  const details = {
    status: "Held" as const,
    createdAt: existing?.deposit.createdAt ?? now,
    updatedAt: now,
    dateSurrendered: existing?.deposit.dateSurrendered ?? now,
    ...(existing?.deposit.verificationStatus ? {verificationStatus: existing.deposit.verificationStatus} : {}),
  };
  let deposit: ISecurityDeposit;
  if (input.type === "Cash") {
    const amount = "amount" in input ? input.amount : undefined;
    if (typeof amount !== "number" || !Number.isSafeInteger(Math.round(amount * 100)) ||
        amount < 0 || Math.round(amount * 100) / 100 !== amount) {
      throw new HTTPError("Enter a cash amount with at most two decimal places.", 400);
    }
    deposit = {...details, type: "Cash", amount, originalAmount: amount, appliedAmount: 0, returnedAmount: 0};
  } else if (input.type === "Government ID") {
    const idType = "IDType" in input && typeof input.IDType === "string" ? input.IDType.trim() : "";
    if (!GOVERNMENT_ID_TYPES.includes(idType)) {
      throw new HTTPError("Select an accepted government ID.", 400);
    }
    deposit = {...details, type: input.type, IDType: idType};
  } else {
    throw new HTTPError("Select a valid deposit type.", 400);
  }

  const primary = !rent.securityDeposit || existing?.id === "primary";
  const additional = rent.additionalSecurityDeposits ?? [];
  if (!primary && existing) deposit.depositId = existing.id;
  if (existing) {
    const payment = await paymentRepo.findByOrderId(String(rent._id), rent.paymentID?.toString());
    if (payment?.status === "paid" || payment?.paidAt) {
      throw new HTTPError("A recorded deposit cannot be edited once the rental is paid in full.", 409);
    }
  }
  const updated = await rentRepo.findByIdAndUpdate(String(rent._id), {
    depositRevision: new Types.ObjectId().toHexString(),
    ...(primary ? {securityDeposit: deposit} : {
      additionalSecurityDeposits: additional.map((item) => item.depositId === depositId ? deposit : item),
    }),
  }, {
    status: rent.status, returnInspectionId: null, damageDepositSettlement: null,
    depositRevision: rent.depositRevision ?? null,
  });
  if (!updated) throw new HTTPError("The rental changed during the deposit update. Refresh and try again.", 409);
  return updated;
}

export const packageRentService = async (
  packageData: IPackageCart,
  paymentData: IPayment,
  rentalDays: number,
  eventDate?: Date,
  address?: IUserAddressInterface,
  notes?: string,
) => {
  validateReservationDate(paymentData, eventDate);
  const items = await validateCheckoutPackages(packageData.packageItems, "rental");
  //total amount

  const totalAmount = packageData.packageItems.reduce((total, packageItem) => {
    return total + (packageItem.rentalTotal ?? 0);
  }, 0);
  //build rent

  const dueDate = computeDueDate(eventDate, rentalDays);
  const normalizedNotes = normalizeNotes(notes);

  const rentData: IRent = {
    userID: new Types.ObjectId(packageData.userId),
    type: "rent",
    rentalPenaltyPolicy: true,
    items,
    isPackage: true,
    totalAmount,
    status: "pending",
    rentalDays: rentalDays ?? RENTAL_RETURN_WINDOW_DAYS,
    ...(eventDate ? {eventDate} : {}),
    ...(dueDate ? {duedate: dueDate} : {}),
    ...(address ? {address} : {}),
    ...(normalizedNotes ? {notes: normalizedNotes} : {}),
  };
  //itemPackageIDS

  const purchasedPackageIds = packageData.packageItems.map(
    (packageItem) => packageItem.packageId,
  );

  //call rent repo
  const rent = rentRepo.createPackageRent(
    rentData,
    items,
    packageData,
    paymentData,
    purchasedPackageIds,
  );

  return rent;
};

export interface OverdueCheckScope {
  userID?: string;
}

export interface OverdueCheckResult {
  overdueMarked: number;
  overdueNotifications: number;
  nearOverdueNotifications: number;
}

export const checkOverdueRentalsService = async (
  scope: OverdueCheckScope = {},
): Promise<OverdueCheckResult> => {
  console.log("Checking overdue rentals...");

  const overdueMarked = await rentRepo.markPastDueActiveRentsOverdue(scope);

  let overdueNotifications = 0;
  const unnotifiedOverdue = await rentRepo.findUnnotifiedOverdueRents(scope);

  for (const rent of unnotifiedOverdue) {
    if (!rent._id) continue;

    // Atomic claim so concurrent logins can never double-notify.
    const claimed = await rentRepo.claimOverdueNotification(
      rent._id.toString(),
    );
    if (!claimed) continue;

    try {
      await notifRepo.create(
        rent.userID.toString(),
        notificationBuilder(
          "overdue-rent",
          rent.referenceID,
          rent._id.toString(),
        ),
      );
      overdueNotifications++;
    } catch (error) {
      // Release the flag so the notification retries on the next check.
      await rentRepo.releaseOverdueNotification(rent._id.toString());
      console.error(
        `Failed to send overdue notification for rent ${rent._id}:`,
        error,
      );
    }
  }

  let nearOverdueNotifications = 0;
  const unnotifiedNearOverdue =
    await rentRepo.findUnnotifiedNearOverdueRents(scope);

  for (const rent of unnotifiedNearOverdue) {
    if (!rent._id) continue;

    const claimed = await rentRepo.claimNearOverdueNotification(
      rent._id.toString(),
    );
    if (!claimed) continue;

    try {
      await notifRepo.create(
        rent.userID.toString(),
        notificationBuilder(
          "near-overdue-rent",
          rent.referenceID,
          rent._id.toString(),
        ),
      );
      nearOverdueNotifications++;
    } catch (error) {
      await rentRepo.releaseNearOverdueNotification(rent._id.toString());
      console.error(
        `Failed to send near-overdue notification for rent ${rent._id}:`,
        error,
      );
    }
  }

  return {overdueMarked, overdueNotifications, nearOverdueNotifications};
};

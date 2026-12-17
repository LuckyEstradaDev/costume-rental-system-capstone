import {Types} from "mongoose";
import type {IPackageCart} from "../interfaces/IPackageCart.js";
import type {IPayment} from "../interfaces/IPayment.js";
import type {IRent} from "../interfaces/IRent.js";
import type {IUserAddressInterface} from "../interfaces/IUser.js";
import {RentRepository} from "../repositories/RentRepository.js";
import {NotificationRepository} from "../repositories/NotificationRepository.js";
import {notificationBuilder} from "../utils/notificationBuilder.js";
import {normalizeNotes} from "../utils/notes.js";
import {validateCheckoutPackages, validateRentalOutfits} from "./checkoutAvailability.service.js";

let rentRepo = new RentRepository();
const notifRepo = new NotificationRepository();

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

export const createRentService = async (data: IRent, paymentData: IPayment) => {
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

export const updateRentByID = async (
  id: string,
  updateData: Partial<IRent>,
) => {
  return rentRepo.findByIdAndUpdate(id, updateData, {returnInspectionId: null});
};

export const packageRentService = async (
  packageData: IPackageCart,
  paymentData: IPayment,
  rentalDays: number,
  eventDate?: Date,
  address?: IUserAddressInterface,
  notes?: string,
) => {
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

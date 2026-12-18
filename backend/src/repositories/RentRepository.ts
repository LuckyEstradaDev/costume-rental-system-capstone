import type {IPackageCart} from "../interfaces/IPackageCart.js";
import type {IPayment} from "../interfaces/IPayment.js";
import type {IRent} from "../interfaces/IRent.js";
import type {Snapshot} from "../interfaces/ISnapshot.js";
import {CartModel} from "../models/CartModel.js";
import {OutfitModel} from "../models/OutfitModel.js";
import {PackageCartModel} from "../models/PackageCartModel.js";
import {PaymentModel} from "../models/PaymentModel.js";
import {RentModel} from "../models/RentModel.js";
import {entityIdentifierFilter} from "../utils/entityIdentifier.js";
import {HTTPError} from "../utils/HttpError.js";
import {buildReservation} from "../utils/reservation.js";

import {PaymentRepository} from "./PaymentRepository.js";

const paymentRepo = new PaymentRepository();

export class RentRepository {
  async createRent(data: IRent, paymentData: IPayment) {
    const reservation = buildReservation(paymentData, data.totalAmount);
    const checkout = {...data};
    delete checkout.securityDeposit;
    delete checkout.additionalSecurityDeposits;
    delete checkout.depositRevision;
    const rent = await RentModel.create({
      ...checkout,
      ...(reservation ? {status: "pending" as const} : {}),
    });

    try {
      const paymentDocument = await paymentRepo.createCheckoutPayments(
        rent._id, rent.totalAmount, paymentData.method, reservation,
      );
      rent.paymentID = paymentDocument._id;
      await rent.save();
    } catch (error) {
      await PaymentModel.deleteMany({orderID: rent._id});
      await RentModel.deleteOne({_id: rent._id});
      throw error;
    }

    await Promise.all(
      data.items.map((item: Snapshot) =>
        //remove the exact rented item from the cart after rent has been placed
        CartModel.findOneAndUpdate(
          {userId: data.userID.toString()},
          {
            $pull: {
              items: {
                outfitId: item.outfitId,
                variantId: item.variantId,
                size: item.size,
                color: item.color,
              },
            },
          },
        ).exec(),
      ),
    );

    return rent;
  }

  async getAllRents() {
    const rents = await RentModel.find().select("-additionalSecurityDeposits -depositRevision").lean().sort({createdAt: -1});
    return this.attachPayments(rents);
  }

  async getById(id: string) {
    const rent = await RentModel.findOne(entityIdentifierFilter(id)).lean();
    return rent;
  }

  async getRentByUserId(id: string) {
    const rents = await RentModel.find({
      userID: id,
    }).lean();

    return this.attachPayments(rents);
  }

  async findByIdAndUpdate(id: string, updateData: Partial<IRent>, filter: Record<string, unknown> = {}) {
    return await RentModel.findOneAndUpdate({_id: id, ...filter}, updateData, {
      new: true,
      runValidators: true,
    });
  }

  async markPastDueActiveRentsOverdue(scope: {userID?: string} = {}) {
    const now = new Date();

    const result = await RentModel.updateMany(
      {
        status: "active",
        duedate: {$lt: now},
        ...scope,
      },
      {$set: {status: "overdue"}},
    );

    return result.modifiedCount;
  }

  async findUnnotifiedOverdueRents(scope: {userID?: string} = {}) {
    return RentModel.find({
      status: "overdue",
      duedate: {$lt: new Date()},
      overdueNotified: {$ne: true},
      ...scope,
    }).lean();
  }

  async findUnnotifiedNearOverdueRents(scope: {userID?: string} = {}) {
    const now = new Date();
    const oneDayFromNow = new Date(now);
    oneDayFromNow.setDate(oneDayFromNow.getDate() + 1);

    return RentModel.find({
      status: "active",
      duedate: {$gte: now, $lte: oneDayFromNow},
      nearOverdueNotified: {$ne: true},
      ...scope,
    }).lean();
  }

  // Atomic claim: only one concurrent caller wins, preventing duplicate notifications.
  async claimOverdueNotification(id: string) {
    return RentModel.findOneAndUpdate(
      {_id: id, overdueNotified: {$ne: true}},
      {$set: {overdueNotified: true}},
      {new: true},
    );
  }

  async claimNearOverdueNotification(id: string) {
    return RentModel.findOneAndUpdate(
      {_id: id, nearOverdueNotified: {$ne: true}},
      {$set: {nearOverdueNotified: true}},
      {new: true},
    );
  }

  async releaseOverdueNotification(id: string) {
    return RentModel.updateOne(
      {_id: id},
      {$set: {overdueNotified: false}},
    );
  }

  async releaseNearOverdueNotification(id: string) {
    return RentModel.updateOne(
      {_id: id},
      {$set: {nearOverdueNotified: false}},
    );
  }

  async createPackageRent(
    rentData: IRent,
    items: Snapshot[],
    packageData: IPackageCart,
    payment: IPayment,
    purchasedPackageIds: string[],
  ) {
    const reservation = buildReservation(payment, rentData.totalAmount);
    const rent = await RentModel.create({
      ...rentData,
      ...(reservation ? {status: "pending" as const} : {}),
    });

    try {
      const paymentDocument = await paymentRepo.createCheckoutPayments(
        rent._id, rent.totalAmount, payment.method, reservation,
      );
      rent.paymentID = paymentDocument._id;
      await rent.save();
    } catch (error) {
      await PaymentModel.deleteMany({orderID: rent._id});
      await RentModel.deleteOne({_id: rent._id});
      throw error;
    }

    //remove the package from the cart

    await PackageCartModel.findOneAndUpdate(
      {userId: packageData.userId},
      {$pull: {packageItems: {packageId: {$in: purchasedPackageIds}}}},
    );

    return rent;
  }

  private async attachPayments<T extends {_id?: unknown; paymentID?: unknown}>(items: T[]) {
    const paymentIds = items
      .map((item) => item.paymentID)
      .filter(Boolean)
      .map(String);
    const itemIds = items
      .map((item) => item._id)
      .filter(Boolean)
      .map(String);
    const paymentsById = await PaymentModel.find({
      _id: {$in: paymentIds},
    }).lean();
    const paymentsByOrder = await PaymentModel.find({
      orderID: {$in: itemIds},
    }).lean();
    const payments = [...paymentsById, ...paymentsByOrder];
    const paymentsByPaymentId = new Map(payments.map((payment) => [payment._id.toString(), payment]));
    const paymentsByOrderId = new Map<string, any[]>();
    for (const payment of payments) {
      const key = payment.orderID?.toString();
      if (!key) continue;
      const group = paymentsByOrderId.get(key) ?? [];
      group.push(payment);
      paymentsByOrderId.set(key, group);
    }
    const compose = (group: any[] = []) => {
      if (group.length === 0) return null;
      if (group.length === 1) return group[0];
      const reservation = group.find((payment) => payment.reservation?.requested);
      const balance = group.find((payment) => !payment.reservation?.requested) ?? group[group.length - 1];
      if (!reservation || !balance || reservation._id.toString() === balance._id.toString()) return balance;
      return {...balance, reservation: reservation.reservation, reservationPaymentId: reservation._id, balancePaymentId: balance._id};
    };

    return items.map((item) => {
      const byOrder = compose(paymentsByOrderId.get(String(item._id)));
      const byId = item.paymentID ? paymentsByPaymentId.get(item.paymentID.toString()) : null;
      if (byOrder) return {...item, payment: byOrder};
      if (byId && byId.reservation?.requested) return {...item, payment: byId};
      return {...item, payment: byId ?? null};
    });
  }
}

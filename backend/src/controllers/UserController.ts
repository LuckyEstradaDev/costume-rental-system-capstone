import type {Request, Response} from "express";
import {handleExchange} from "../services/exchange.service.js";

import {
  getAllRentsAndOrdersService,
  getOrderOrRentByIdService,
  getOrderRefundRequested,
  getRentsAndOrdersByUserIdService,
  getRefundRequestDetails,
  hasAdminAccessService,
  markOrderOrRentPaymentPaidService,
  requestOrderRefundService,
  updateOrderOrRentStatusService,
} from "../services/user.service.js";
import {sendErrorResponse} from "../utils/sendErrorResponse.js";
import type {OrderStatus} from "../interfaces/IOrder.js";
import type {RentStatus} from "../interfaces/IRent.js";
import type {ITokenRequest} from "../interfaces/ITokenReq.js";
import {getRemainingBalance} from "../utils/reservation.js";


export async function exchangeOrderItem(req: ITokenRequest, res: Response) {
  try {
    if (!req.user?._id) return res.sendStatus(401);
    await handleExchange(String(req.params.id), String(req.user._id), req.body ?? {},
      typeof req.params.exchangeId === "string" ? req.params.exchangeId : undefined);
    return res.sendStatus(204);
  } catch (error) {
    return sendErrorResponse(res, error, "Unable to update exchange.");
  }
}

export const getAllRentsAndOrders = async (_req: Request, res: Response) => {
  try {
    const data = await getAllRentsAndOrdersService();
    return res.status(200).json({message: "Orders fetched successfully", data});
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to fetch all orders and rents.");
  }
};

export const getRentsAndOrdersByUserId = async (req: Request, res: Response) => {
  const userId = req.params.id as string;
  try {
    const data = await getRentsAndOrdersByUserIdService(userId);
    res.status(200).json({message: "Data fetched successfully", data});
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to fetch user orders and rents.");
  }
};

export const getOrderOrRentById = async (req: ITokenRequest, res: Response) => {
  const orderId = req.params.id as string;

  try {
    const order = await getOrderOrRentByIdService(orderId);

    if (!order) {
      return res.status(404).json({message: "Order not found."});
    }

    const isOwner = String(order.userID) === String(req.user?._id);
    const hasAdminAccess = await hasAdminAccessService(String(req.user?._id));
    if (!isOwner && !hasAdminAccess) {
      return res.status(404).json({message: "Order not found."});
    }

    const refundRequested = await getOrderRefundRequested(order);
    const refund = getRefundRequestDetails(order, refundRequested);
    return res.status(200).json({
      message: "Order fetched successfully",
      data: {...order, refundRequested, refund},
    });
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to fetch order or rent.");
  }
};

export const requestOrderRefund = async (req: ITokenRequest, res: Response) => {
  const {id} = req.params;
  if (typeof id !== "string" || !id.trim()) {
    return res.status(400).json({message: "Order reference is required."});
  }
  if (typeof req.user?._id !== "string" || !req.user._id) {
    return res.status(401).json({message: "Unauthorized user."});
  }

  try {
    const data = await requestOrderRefundService(id, req.user._id);
    return res.status(200).json({message: "Refund request sent.", data});
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to request a refund.");
  }
};

export const updateOrderOrRentStatus = async (
  req: ITokenRequest,
  res: Response,
) => {
  const orderId = req.params.id as string;
  const status = req.body.status as OrderStatus | RentStatus;

  if (!status) {
    return res.status(400).json({message: "Status is required."});
  }

  try {
    const existingOrder = await getOrderOrRentByIdService(orderId);

    if (!existingOrder) {
      return res.status(404).json({message: "Order not found."});
    }

    const isOwner = String(existingOrder.userID) === String(req.user?._id);
    const hasAdminAccess = await hasAdminAccessService(String(req.user?._id));
    if (!isOwner && !hasAdminAccess) {
      return res.status(404).json({message: "Order not found."});
    }

    const customerCancellableStatuses =
      existingOrder.type === "rent"
        ? ["pending", "reserved", "ready", "active", "overdue"]
        : ["pending", "reserved", "ready"];

    if (
      !hasAdminAccess &&
      (status !== "cancelled" ||
        !customerCancellableStatuses.includes(existingOrder.status ?? ""))
    ) {
      return res.status(403).json({message: "You cannot update this order."});
    }

    const order = await updateOrderOrRentStatusService(orderId, status, {
      staff: hasAdminAccess,
      reason: req.body.reason,
    });

    if (!order) {
      return res.status(404).json({message: "Order not found."});
    }

    return res.status(200).json({
      message: "Order status updated successfully",
      data: order,
    });
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to update order or rent status.");
  }
};

export const markOrderOrRentPaymentPaid = async (req: Request, res: Response) => {
  const orderId = req.params.id as string;
  const cash = req.body.cash === undefined ? undefined : Number(req.body.cash);
  const cashAmount = cash;

  if (cashAmount !== undefined && (!Number.isFinite(cashAmount) || cashAmount < 0)) {
    return res.status(400).json({message: "Cash amount must be valid."});
  }

  try {
    const existingOrder = await getOrderOrRentByIdService(orderId);

    if (!existingOrder) {
      return res.status(404).json({message: "Order not found."});
    }

    const amountDue = getRemainingBalance(
      existingOrder.payment,
      existingOrder.totalAmount,
    );

    if (
      existingOrder.payment?.method === "cash" &&
      (cashAmount === undefined || cashAmount < amountDue)
    ) {
      return res.status(400).json({
        message: "Cash amount must be at least the remaining balance.",
      });
    }

    const order = await markOrderOrRentPaymentPaidService(orderId, cashAmount);

    if (!order) {
      return res.status(404).json({message: "Order not found."});
    }

    return res.status(200).json({
      message: "Order payment marked as paid successfully",
      data: order,
    });
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to mark order or rent payment as paid.");
  }
};

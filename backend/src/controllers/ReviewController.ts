import type {Request, Response} from "express";
import {
  addReviewService,
  moderateReviewService,
  deleteReviewService,
  getAllReviewsService,
  getOutfitRatingsService,
  getReviewsByOutfitIdService,
  getReviewsByUserIdService,
  updateReviewService,
} from "../services/review.service.js";
import {sendErrorResponse} from "../utils/sendErrorResponse.js";
import type {IReview} from "../interfaces/IReview.js";
import type {ITokenRequest} from "../interfaces/ITokenReq.js";

export const addReviewController = async (req: Request, res: Response) => {
  try {
    const {outfitID, userID, orderID, stars, comment, userSnapshot} =
      req.body as IReview;
    const reviewOutfitId = outfitID;
    const reviewUserId = userID;
    const numericStars = Number(stars);

    if (!reviewOutfitId) {
      return res.status(400).json({message: "outfitID is required"});
    }

    if (!reviewUserId) {
      return res.status(400).json({message: "userID is required"});
    }

    if (!Number.isFinite(numericStars)) {
      return res.status(400).json({message: "stars is required"});
    }

    if (numericStars < 1 || numericStars > 5) {
      return res.status(400).json({message: "stars must be between 1 and 5"});
    }

    const reviewData = {
      outfitID: reviewOutfitId,
      userID: reviewUserId,
      orderID: orderID,
      stars: numericStars,
      userSnapshot: userSnapshot || {fullname: "Anonymous"},
      comment: comment || "",
    };

    console.log("Received review data:", reviewData);

    const review = await addReviewService(reviewData);

    return res.status(201).json(review);
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to add review.");
  }
};

export const getAllReviewsController = async (req: Request, res: Response) => {
  try {
    const reviews = await getAllReviewsService(req.path === "/moderation");

    return res.status(200).json(reviews);
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to fetch reviews.");
  }
};

export const getOutfitRatingsController = async (_req: Request, res: Response) => {
  try {
    const ratings = await getOutfitRatingsService();
    return res.status(200).json(ratings);
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to fetch outfit ratings.");
  }
};

export const getReviewsByOutfitIdController = async (
  req: Request,
  res: Response,
) => {
  try {
    const {outfitID} = req.params as {outfitID: string};

    const reviews = await getReviewsByOutfitIdService(outfitID);

    return res.status(200).json(reviews);
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to fetch outfit reviews.");
  }
};

export const updateReviewController = async (req: Request, res: Response) => {
  try {
    const {reviewID} = req.params as {reviewID: string};
    const {stars, comment} = req.body as {
      stars?: number | string;
      comment?: string;
    };
    const numericStars = Number(stars);

    if (!Number.isFinite(numericStars)) {
      return res.status(400).json({message: "stars is required"});
    }

    if (numericStars < 1 || numericStars > 5) {
      return res.status(400).json({message: "stars must be between 1 and 5"});
    }

    const review = await updateReviewService(reviewID, {
      stars: numericStars,
      comment: comment || "",
    });

    if (!review) {
      return res.status(404).json({message: "Review not found."});
    }

    return res.status(200).json(review);
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to update review.");
  }
};

export const getReviewsByUserIdController = async (
  req: ITokenRequest,
  res: Response,
) => {
  try {
    const {userID} = req.params as {userID: string};
    if (req.user?._id !== userID) {
      return res.status(403).json({message: "Access denied."});
    }

    const reviews = await getReviewsByUserIdService(userID);

    return res.status(200).json(reviews);
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to fetch user reviews.");
  }
};

export const deleteReviewController = async (req: Request, res: Response) => {
  try {
    const {reviewID} = req.params as {reviewID: string};

    await deleteReviewService(reviewID);

    return res.status(204).send();
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to delete review.");
  }
};

export const moderateReviewController = async (req: ITokenRequest, res: Response) => {
  try {
    const {reviewID} = req.params as {reviewID: string};
    const {commentHidden, reply} = req.body ?? {};
    const role = req.user?.role;
    if (role !== "admin" && role !== "staff") return res.status(403).json({message: "Access denied."});
    if (!/^[a-f0-9]{24}$/i.test(reviewID) ||
        (commentHidden === undefined && reply === undefined) ||
        (commentHidden !== undefined && typeof commentHidden !== "boolean") ||
        (reply !== undefined && (typeof reply !== "string" || !reply.trim() || reply.trim().length > 2000))) {
      return res.status(400).json({message: "Invalid review moderation request."});
    }
    const review = await moderateReviewService(reviewID, {
      ...(commentHidden === undefined ? {} : {commentHidden}),
      ...(reply === undefined ? {} : {reply: reply.trim(), replyRole: role}),
    });
    if (!review) return res.status(404).json({message: "Review not found."});
    return res.json(review);
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to update review moderation.");
  }
};

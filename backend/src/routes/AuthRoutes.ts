import express from "express";
import {
  authenticateUserController,
  loginController,
  registerController,
  signOutController,
  updateProfileController,
  markNotificationReadController,
} from "../controllers/AuthController.js";
import {authenticateIncludingOwner, authenticateToken} from "../middleware/authenticateToken.js";
import {requireAccountRole} from "../middleware/requireAccountRole.js";
import {authLimiter} from "../middleware/rateLimiting.js";
import {forgotPasswordController, resetPasswordController, verifyResetCodeController} from "../controllers/PasswordResetController.js";
const router = express.Router();
const requireAdmin = requireAccountRole("admin");

router.post("/register", (req, res, next) => {
  if (!["staff", "admin", "owner"].includes(req.body?.role)) return next();
  return authenticateToken(req, res, () => requireAdmin(req, res, next));
}, registerController);
router.post("/login", loginController);
router.post("/forgot-password", authLimiter, forgotPasswordController);
router.post("/verify-reset-code", authLimiter, verifyResetCodeController);
router.post("/reset-password", authLimiter, resetPasswordController);
router.get("/me", authenticateIncludingOwner, authenticateUserController);
router.patch("/me", authenticateToken, updateProfileController);
router.patch(
  "/me/notifications/:notificationId/read",
  authenticateToken,
  markNotificationReadController,
);
router.post("/sign-out", signOutController);

export default router;

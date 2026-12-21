import express from "express";
import {quickPayOrder, quickPayWebhook} from "../controllers/QuickPayController.js";
import {authenticateToken} from "../middleware/authenticateToken.js";

const router = express.Router();
router.post("/webhook", express.raw({type: "application/json"}), quickPayWebhook);
router.get("/orders/:reference", authenticateToken, quickPayOrder);
router.post("/orders/:reference", authenticateToken, quickPayOrder);

export default router;

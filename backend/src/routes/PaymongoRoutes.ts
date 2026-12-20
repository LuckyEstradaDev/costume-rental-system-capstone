import express from "express";
import {liveWebhookHandler, Payment, webhookHandler} from "../controllers/PaymongoController.js";
import {authenticateToken} from "../middleware/authenticateToken.js";
const router = express.Router();

router.post("/intents/:orderId", authenticateToken, Payment);
router.post("/webhook", webhookHandler);
router.post("/webhook/live", liveWebhookHandler);

export default router;

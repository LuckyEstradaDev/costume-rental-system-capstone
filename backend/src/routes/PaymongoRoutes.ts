import express from "express";
import {Payment, simulatePayment, webhookHandler} from "../controllers/PaymongoController.js";
import {authenticateToken} from "../middleware/authenticateToken.js";
const router = express.Router();

router.post("/intents/:orderId", authenticateToken, Payment);
router.post("/intents/:orderId/:intentId/simulate", authenticateToken, simulatePayment);
router.post("/webhook", webhookHandler);

export default router;

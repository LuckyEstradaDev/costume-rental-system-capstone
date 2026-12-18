import express from "express";
import {uploadFile} from "../middleware/uploadFile.js";
import * as controller from "../controllers/DamageController.js";
import {authenticateToken} from "../middleware/authenticateToken.js";
import {requireAccountRole} from "../middleware/requireAccountRole.js";

const router = express.Router();
const staff = requireAccountRole("admin", "staff");

router.use(authenticateToken);
router.get("/orders/:id/cases", controller.listOrderDamage);
router.get("/orders/:id/inspection", staff, controller.getInspectionContext);
router.post("/orders/:id/handover", staff, controller.postHandover);
router.post("/orders/:id/return", staff, controller.postReturnInspection);
router.post("/orders/:id/penalty/handover", staff, controller.postPenaltyHandover);
router.post("/orders/:id/exchanges/:exchangeId/inspection", staff, controller.postExchangeInspection);
router.post("/orders/:id/exchanges/:exchangeId/handover", staff, controller.postReplacementHandover);
router.get("/outfits/:id/cases", staff, controller.listInventoryDamage);
router.get("/inventory/cases", staff, controller.listDamagedOutfits);
router.post("/inventory", staff, controller.postInventoryDamage);
router.post("/cases/:id/retry", staff, controller.retryInventoryDamage);
router.post("/cases/:id/checkout", staff, controller.createDamageCheckout);
router.post("/cases/:id/counter/prepare", staff, controller.startDamageCounterPayment);
router.post("/cases/:id/counter/confirm", staff, controller.confirmDamageCounterPayment);
router.post("/orders/:id/photos", staff, uploadFile("photo"), controller.postDamagePhoto);
router.post("/photos", staff, uploadFile("photo"), controller.postDamagePhoto);
router.get("/photos/:id", controller.readDamagePhoto);

export default router;

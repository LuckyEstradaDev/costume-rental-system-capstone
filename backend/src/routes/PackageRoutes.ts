import express from "express";
import {
  createPackageController,
  deletePackageController,
  getAllPackagesController,
  getPackageByIdController,
  updatePackageController,
} from "../controllers/PackageController.js";
import {authenticateToken} from "../middleware/authenticateToken.js";
import {requireAccountRole} from "../middleware/requireAccountRole.js";

const router = express.Router();

router.post("/", authenticateToken, requireAccountRole("admin", "staff"), createPackageController);
router.get("/", getAllPackagesController);
router.get("/:id", getPackageByIdController);
router.patch("/:id", authenticateToken, requireAccountRole("admin", "staff"), updatePackageController);
router.delete("/:id", authenticateToken, deletePackageController);

export default router;

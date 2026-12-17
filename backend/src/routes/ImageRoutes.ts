import express from "express";
import {uploadFile} from "../middleware/uploadFile.js";
import {
  ImageController,
  ModelController,
} from "../controllers/ImageController.js";
import {authenticateToken} from "../middleware/authenticateToken.js";
const router = express.Router();


router.post(
  "/upload",
  authenticateToken,
  uploadFile("image"),
  ImageController,
);

router.post(
  "/upload-model",
  authenticateToken,
  uploadFile("model"),
  ModelController,
);

export default router;

import type {RequestHandler} from "express";
import multer from "multer";

export function uploadFile(field: "photo" | "image" | "model"): RequestHandler {
  const limit = field === "photo" ? 5 : 50;
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: {fileSize: limit * 1024 * 1024 + 1, files: 1, fields: 0},
  }).single(field);

  return (req, res, next) => {
    parse(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({message: `Choose a file of ${limit} MB or less.`});
      } else if (error || !req.file) {
        res.status(400).json({message: "Choose one file and try again."});
      } else {
        next();
      }
    });
  };
}

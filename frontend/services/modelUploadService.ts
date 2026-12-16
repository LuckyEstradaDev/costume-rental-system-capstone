import {uploadFile} from "./fileUpload";

export const modelUploadService = (file: File) =>
  uploadFile<{url: string}>("/api/cloudinary/upload-model", "model", file);

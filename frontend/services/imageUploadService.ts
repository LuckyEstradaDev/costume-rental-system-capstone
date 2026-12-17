import {uploadFile} from "./fileUpload";

export const imageUploadService = (file: File) =>
  uploadFile<{url: string}>("/api/cloudinary/upload", "image", file);

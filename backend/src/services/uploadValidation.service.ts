import {HTTPError} from "../utils/HttpError.js";

export function validatePhoto({buffer, originalname}: Express.Multer.File) {
  const header = buffer.subarray(0, 12).toString("hex");
  if (/\.jpe?g$/i.test(originalname) && header.startsWith("ffd8ff")) return "image/jpeg";
  if (/\.png$/i.test(originalname) && header.startsWith("89504e470d0a1a0a")) return "image/png";
  if (/\.webp$/i.test(originalname) && /^52494646.{8}57454250$/.test(header)) return "image/webp";
  throw new HTTPError("Choose a valid JPG, PNG or WebP image.", 400);
}

export function validateModel({buffer, originalname}: Express.Multer.File) {
  const invalid = new HTTPError("Choose a valid GLB 2.0 model (.glb).", 400);
  if (!/\.glb$/i.test(originalname) || buffer.length < 20 ||
      buffer.readUInt32LE(0) !== 0x46546c67 || buffer.readUInt32LE(4) !== 2 ||
      buffer.readUInt32LE(8) !== buffer.length || buffer.readUInt32LE(16) !== 0x4e4f534a) {
    throw invalid;
  }
  let offset = 12;
  while (offset < buffer.length) {
    if (offset + 8 > buffer.length) throw invalid;
    const size = buffer.readUInt32LE(offset);
    offset += 8 + size;
    if (size % 4 || offset > buffer.length) throw invalid;
  }
  try {
    const json = buffer.toString("utf8", 20, 20 + buffer.readUInt32LE(12));
    const model = JSON.parse(json);
    if (model?.asset?.version !== "2.0") throw invalid;
  } catch {
    throw invalid;
  }
}

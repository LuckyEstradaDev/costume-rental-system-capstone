import {createHash} from "node:crypto";
import cloudinary from "../config/cloudinary.js";
import {HTTPError} from "../utils/HttpError.js";

export type StoredDamagePhoto = {publicId: string; format: string; digest: string};

export const damagePhotoDigest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export async function storeDamagePhoto(database: string, id: string, bytes: Buffer): Promise<StoredDamagePhoto> {
  const digest = damagePhotoDigest(bytes);
  const namespace = damagePhotoDigest(Buffer.from(database)).slice(0, 16);
  const publicId = `costume_rentals/damage/${namespace}/${id}-${digest.slice(0, 16)}`;
  const format = await new Promise<string>((resolve, reject) => {
    const upload = cloudinary.uploader.upload_stream({
      public_id: publicId, resource_type: "image", type: "authenticated", overwrite: false,
    }, (error, result) => {
      if (error || !result?.format) reject(new HTTPError("Unable to store the damage photo.", 502));
      else resolve(result.format);
    });
    upload.on("error", () => reject(new HTTPError("Unable to store the damage photo.", 502)));
    upload.end(bytes);
  });
  return {publicId, format, digest};
}

export async function readStoredDamagePhoto(photo: StoredDamagePhoto) {
  const url = cloudinary.url(photo.publicId, {
    secure: true, type: "authenticated", resource_type: "image", sign_url: true, format: photo.format,
  });
  const response = await fetch(url, {redirect: "error", signal: AbortSignal.timeout(15000)});
  if (!response.ok) throw new HTTPError("Unable to retrieve the damage photo.", 502);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (damagePhotoDigest(bytes) !== photo.digest) throw new HTTPError("Damage photo could not be verified.", 502);
  return bytes;
}

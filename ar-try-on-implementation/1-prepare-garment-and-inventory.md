# 1. Garment upload and inventory

```mermaid
flowchart TD
    S1["1. Upload the garment and save inventory"] --> S2["2. Open try-on and start the camera"]
    S2 --> S3["3. Track the pose and project landmarks"]
    S3 --> S4["4. Load, rig, and render the garment"]
    S4 --> S5["5. Capture and mark body measurements"]
    S5 --> S6["6. Evaluate size and show fit feedback"]
    S6 --> S7["7. Verify with repository tests"]
```

1. Garment upload and inventory
2. [Storefront entry point, camera, and runtime](2-open-try-on-and-start-camera.md)
3. [MediaPipe pose tracking and projection](3-track-pose-and-project-landmarks.md)
4. [Garment loading, rigging, and rendering](4-load-and-render-garment.md)
5. [Frozen-frame body measurement](5-capture-body-measurements.md)
6. [Size evaluation and fit feedback](6-evaluate-fit-and-show-feedback.md)
7. [Repository tests](7-verify-and-troubleshoot.md)

## Garment asset

[Rigged Barong GLB](../artifacts/AR/BARONG-rigged.glb)

[Blender source](../artifacts/AR/BARONG-rigged.blend)

## Inventory form

**Code** - [OutfitModal.tsx excerpt](../frontend/features/admin-dashboard/inventory-tab/components/OutfitModal.tsx#L554)

```tsx
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-foreground">3D Model (.glb)</Label>
                <FileUpload
                  model
                  label="AR model"
                  disabled={isBusy}
                  files={outfitFormData.modelURL ? [outfitFormData.modelURL] : []}
                  onChange={([file]) => setFormData((prev) => ({...prev, modelURL: file}))}
                  onRemove={() => setFormData((prev) => ({...prev, modelURL: undefined}))}
                />
              </div>
```

**Code** - [OutfitModal.tsx excerpt](../frontend/features/admin-dashboard/inventory-tab/components/OutfitModal.tsx#L104)

```tsx
// A short alias so we don't repeat the long nested type everywhere
type SizeMeasurements = NonNullable<
  IOutfit["variants"][number]["sizes"][number]["measurements"]
>;

// One entry in the measurements form (chest, waist, etc.)
type MeasurementField = {
  key: keyof SizeMeasurements;
  label: string;
  placeholder: string;
};

const MEASUREMENT_FIELDS: MeasurementField[] = [
  {key: "chest", label: "Chest (in)", placeholder: "e.g. 36"},
  {key: "bust", label: "Bust (in)", placeholder: "e.g. 35"},
  {key: "waist", label: "Waist (in)", placeholder: "e.g. 28"},
  {key: "hips", label: "Hips (in)", placeholder: "e.g. 38"},
  {key: "shoulder", label: "Shoulder (in)", placeholder: "e.g. 17"},
  {key: "sleeveLength", label: "Sleeve length (in)", placeholder: "e.g. 24"},
  {key: "neck", label: "Neck (in)", placeholder: "e.g. 15"},
  {key: "inseam", label: "Inseam (in)", placeholder: "e.g. 31"},
  {key: "outfitLength", label: "Outfit length (in)", placeholder: "e.g. 47"},
];
```

**Code** - [OutfitModal.tsx excerpt](../frontend/features/admin-dashboard/inventory-tab/components/OutfitModal.tsx#L750)

```tsx
                                {/* Measurements panel */}
                                {isPanelOpen && (
                                  <div className="ml-2 rounded-xl border border-border/40 bg-background/60 p-3 space-y-2">
                                    <p className="text-base font-medium text-muted-foreground mb-2 leading-relaxed">
                                      Body measurements in inches (all fields are
                                      optional)
                                    </p>
                                    <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-3">
                                      {MEASUREMENT_FIELDS.map(
                                        ({key, label, placeholder}) => (
                                          <div key={key} className="space-y-1">
                                            <Label className="text-[11px] text-muted-foreground">
                                              {label}
                                            </Label>
                                            <Input
                                              type="number"
                                              min={0}
                                              aria-label={label}
                                              onChange={(event) => {
                                                const value = Number(event.target.value);
                                                updateSize(variant.rowKey, size.rowKey, (current) => ({
                                                  ...current,
                                                  measurements: {...current.measurements, [key]: value},
                                                }));
                                              }}
                                              placeholder={placeholder}
                                              value={
                                                measurements[key] != null &&
                                                (measurements[key] as number) > 0
                                                  ? (measurements[key] as number)
                                                  : ""
                                              }
                                              className="h-8 rounded-md border-border/60 bg-muted/20 text-xs focus-visible:bg-background"
                                            />
                                          </div>
                                        ),
                                      )}
                                    </div>
                                  </div>
                                )}
```

## Upload the GLB

**Code** - [modelUploadService.ts](../frontend/services/modelUploadService.ts)

```ts
import {uploadFile} from "./fileUpload";

export const modelUploadService = (file: File) =>
  uploadFile<{url: string}>("/api/cloudinary/upload-model", "model", file);
```

**Code** - [fileUpload.ts](../frontend/services/fileUpload.ts)

```ts
import {isAxiosError} from "axios";
import {api} from "@/lib/axios";

const progress = new WeakMap<File, number>();
const listeners = new Set<() => void>();

export const getProgress = (file: File) => progress.get(file);
export function subscribeProgress(callback: () => void) {
  listeners.add(callback);
  return () => {listeners.delete(callback)};
}

export class UploadError extends Error {}

export async function uploadFile<T>(path: string, field: string, file: File) {
  const data = new FormData();
  // For GLB uploads, the backend expects the file under "model".
  data.append(field, file);
  const update = (percent: number) => {
    progress.set(file, percent);
    listeners.forEach((listener) => listener());
  };
  update(0);
  try {
    const response = await api.post<T>(path, data, {
      onUploadProgress: ({progress}) => {
        if (progress != null) update(Math.min(99, Math.floor(progress * 100)));
      },
    });
    update(100);
    return response;
  } catch (error) {
    update(-1);
    const response = isAxiosError<{message?: string}>(error) ? error.response : undefined;
    const message = response?.status === 413 ? "The server rejected the file size. Choose a smaller file."
      : response?.status === 400 ? response.data?.message
      : !response ? "Check your connection and try again." : undefined;
    throw new UploadError(`Could not upload ${file.name}. ${message || "Try again or choose another file."}`);
  }
}
```

**Code** - [app.ts excerpt](../backend/src/app.ts#L47)

```ts
app.use("/api/outfits", OutfitRoutes);
app.use("/api/cloudinary", ImageRoutes);
```

**Code** - [ImageRoutes.ts excerpt](../backend/src/routes/ImageRoutes.ts#L18)

```ts
router.post(
  "/upload-model",
  authenticateToken,
  uploadFile("model"),
  ModelController,
);
```

**Code** - [uploadFile.ts](../backend/src/middleware/uploadFile.ts)

```ts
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
```

**Code** - [uploadValidation.service.ts excerpt](../backend/src/services/uploadValidation.service.ts#L11)

```ts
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
```

**Code** - [ImageController.ts excerpt](../backend/src/controllers/ImageController.ts#L1)

```ts
import {validatePhoto, validateModel} from "../services/uploadValidation.service.js";
import type {Response, Request} from "express";
import {Readable} from "stream";
import cloudinary from "../config/cloudinary.js";
import {HTTPError} from "../utils/HttpError.js";
import {sendErrorResponse} from "../utils/sendErrorResponse.js";

type UploadOptions = {
  resourceType?: "image" | "raw";
  folder?: string;
  publicId?: string;
};

const uploadBufferToCloudinary = (
  buffer: Buffer,
  {
    resourceType = "image",
    folder = "costume_rentals",
    publicId,
  }: UploadOptions = {},
) => {
  return new Promise<any>((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        resource_type: resourceType,
        folder,
        ...(publicId ? {public_id: publicId} : {}),
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      },
    );

    const readable = new Readable();
    readable.push(buffer);
    readable.push(null);
    readable.pipe(uploadStream);
  });
};
```

**Code** - [ImageController.ts excerpt](../backend/src/controllers/ImageController.ts#L56)

```ts
export const ModelController = async (req: Request, res: Response) => {
  try {
    if (!req.file?.buffer) throw new HTTPError("Missing model file.", 404);

    // Check the GLB structure before sending the file to Cloudinary.
    validateModel(req.file);
    const originalName = req.file.originalname;

    // A GLB is not an image, so it is uploaded as a raw asset and delivered
    // untouched. Raw uploads keep the extension in the public id, which is what
    // keeps it on the returned URL.
    const baseName =
      originalName
        .replace(/\.glb$/i, "")
        .replace(/[^a-zA-Z0-9-_]+/g, "-")
        .slice(0, 60) || "model";

    const result = await uploadBufferToCloudinary(req.file.buffer, {
      resourceType: "raw",
      folder: "costume_rentals/models",
      publicId: `${baseName}-${Date.now()}.glb`,
    });

    res.json({
      url: result.secure_url,
    });
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to upload model.");
  }
};
```

## Save the model URL with the outfit

**Code** - [OutfitModal.tsx excerpt](../frontend/features/admin-dashboard/inventory-tab/components/OutfitModal.tsx#L87)

```tsx
function withoutRowKey<T extends {rowKey: string}>(row: T): Omit<T, "rowKey"> {
  const copy: Omit<T, "rowKey"> & {rowKey?: string} = {...row};
  delete copy.rowKey;
  return copy;
}

function toOutfit(draft: OutfitDraft, sortSizes = false): IOutfit {
  return {
    ...draft,
    variants: draft.variants.map((variant) => {
      const sizes = variant.sizes.map(withoutRowKey);
      if (sortSizes) sizes.sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
      return {...withoutRowKey(variant), sizes};
    }),
  };
}
```

### Start the create request

The create handler requires an outfit photo and blocks duplicate submissions. Once it has the photo URL, it can resolve the selected 3D model.

**Code** - [OutfitModal.tsx](../frontend/features/admin-dashboard/inventory-tab/components/OutfitModal.tsx#L255)

```tsx
  const handleSubmit = async () => {
    if (!outfitFormData.imageURL) {
      notify({
        title: "Picture required",
        description: "Upload a picture before adding the outfit.",
        variant: "error",
      });
      return;
    }

    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      let imageURLString: string;
      if (outfitFormData.imageURL instanceof File) {
        const {data} = await imageUploadService(outfitFormData.imageURL);
        imageURLString = data.url;
      } else {
        imageURLString = outfitFormData.imageURL as string;
      }

```

### Resolve the new model URL and validate sizes

A newly selected GLB is uploaded to get its URL. The handler then checks that each size has a label before building the outfit payload.

**Code** - [OutfitModal.tsx](../frontend/features/admin-dashboard/inventory-tab/components/OutfitModal.tsx#L278)

```tsx
      // Resolve a new file to a URL before building the outfit payload.
      let modelURLString: string | undefined;
      if (outfitFormData.modelURL instanceof File) {
        const {data} = await modelUploadService(outfitFormData.modelURL);
        modelURLString = data.url;
      } else {
        modelURLString = outfitFormData.modelURL as string | undefined;
      }

      const isMissingSize = outfitFormData.variants.some((variant) =>
        variant.sizes.some((size) => size.size.trim() === ""),
      );

      if (isMissingSize) {
        notify({
          title: "Missing field",
          description:
            "Unable to add outfit. Please fill out missing size field.",
          variant: "error",
        });
        return;
      }

```

### Save the new outfit and handle the result

The create mutation receives the resolved URLs and size data. The edit handler follows the same save pattern for an existing outfit.

**Code** - [OutfitModal.tsx](../frontend/features/admin-dashboard/inventory-tab/components/OutfitModal.tsx#L300)

```tsx
      const payload: IOutfit = {
        ...toOutfit(outfitFormData, true),
        imageURL: imageURLString,
        modelURL: modelURLString,
      };

      await addOutfitMutation.mutateAsync(payload);
      setModalOpen(false);
      notify({
        title: "Outfit added",
        description: "The outfit was added to inventory.",
        variant: "success",
      });
    } catch (error) {
      console.error(error);
      notify({
        title: "Save failed",
        description: error instanceof UploadError ? error.message : "Unable to add outfit. Please try again.",
        variant: "error",
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

```

### Start the edit request and validate sizes

The edit handler blocks duplicate submissions and checks the size labels. After validation, it can resolve any replacement files.

**Code** - [OutfitModal.tsx](../frontend/features/admin-dashboard/inventory-tab/components/OutfitModal.tsx#L326)

```tsx
  const handleEdit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const isMissingSize = outfitFormData.variants.some((variant) =>
        variant.sizes.some((size) => size.size.trim() === ""),
      );

      if (isMissingSize) {
        notify({
          title: "Missing field",
          description:
            "Unable to add outfit. Please fill out missing size field.",
          variant: "error",
        });
        return;
      }

```

### Resolve the edited files and save the outfit

Changed files are uploaded and existing URLs are reused. The update sends the resolved model URL and variant data through the outfit API to the schema below.

**Code** - [OutfitModal.tsx](../frontend/features/admin-dashboard/inventory-tab/components/OutfitModal.tsx#L346)

```tsx
      // Resolve both files up front so a changed model never rides along as a
      // raw `File` (it would serialize to `{}` in the JSON body).
      const imageURL =
        outfitFormData.imageURL instanceof File
          ? (await imageUploadService(outfitFormData.imageURL)).data.url
          : (outfitFormData.imageURL as string | undefined);

      const modelURL =
        outfitFormData.modelURL instanceof File
          ? (await modelUploadService(outfitFormData.modelURL)).data.url
          : (outfitFormData.modelURL as string | undefined);

      const updateData: IOutfit = {
        ...toOutfit(outfitFormData, true),
        imageURL,
        modelURL,
      };

      await updateOutfitMutation.mutateAsync({
        outfitId: outfitFormData._id!,
        updateData,
      });
      setModalOpen(false);
      notify({
        title: "Outfit updated",
        description: "The outfit was successfully updated.",
        variant: "success",
      });
    } catch (error) {
      console.error(error);
      notify({
        title: "Update failed",
        description: error instanceof UploadError ? error.message : "Unable to update outfit. Please try again.",
        variant: "error",
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };
```

**Code** - [outfitService.tsx excerpt](../frontend/features/admin-dashboard/inventory-tab/services/outfitService.tsx#L11)

```tsx
export const addOutfitService = async (outfitData: IOutfit) => {
  return api.post("/api/outfits", outfitData);
};
```

**Code** - [outfitService.tsx excerpt](../frontend/features/admin-dashboard/inventory-tab/services/outfitService.tsx#L37)

```tsx
export const updateOutfit = async ({
  outfitId,
  updateData,
}: {
  outfitId: string;
  updateData: Partial<IOutfit>;
}) => {
  return api.patch(`/api/outfits/${outfitId}`, updateData);
};
```

**Code** - [OutfitRoutes.ts excerpt](../backend/src/routes/OutfitRoutes.ts#L15)

```ts
router.post("/", authenticateToken, createOutfitController);
router.get("/", getOutfitsController);
router.get("/stats", authenticateToken, getOutfitStatsController);
router.get("/:id/sold", getOutfitSoldCountController);
router.get("/:id/rented", getOutfitRentedCountController);
router.get("/:id", getOutfitByIdController);
router.patch("/:id", authenticateToken, updateOutfitController);
```

**Code** - [OutfitController.ts excerpt](../backend/src/controllers/OutfitController.ts#L14)

```ts
export const createOutfitController = async (req: Request, res: Response) => {
  try {
    await createOutfitService(req.body);
    return res.status(200).json({message: "Outfit created successfully."});
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to create outfit.");
  }
};
```

**Code** - [OutfitController.ts excerpt](../backend/src/controllers/OutfitController.ts#L45)

```ts
export const updateOutfitController = async (req: Request, res: Response) => {
  try {
    const {id} = req.params as {id: string};
    const updateData = req.body;
    const outfits = await updateOutfitService(id, updateData);
    return res.status(200).json(outfits);
  } catch (error) {
    return sendErrorResponse(res, error, "Failed to update outfit.");
  }
};
```

**Code** - [outfit.service.ts excerpt](../backend/src/services/outfit.service.ts#L1)

```ts
import type {IOutfit} from "../interfaces/IOutfit.js";
import {OutfitRepository} from "../repositories/OutfitRepository.js";
import {HTTPError} from "../utils/HttpError.js";

const outfitRepo = new OutfitRepository();

export const createOutfitService = async (data: IOutfit) => {
  if (typeof data?.imageURL !== "string" || !data.imageURL.trim()) {
    throw new HTTPError("An outfit picture is required.", 400);
  }

  return outfitRepo.createOutfit(data);
};
```

**Code** - [outfit.service.ts excerpt](../backend/src/services/outfit.service.ts#L23)

```ts
export const updateOutfitService = async (
  id: string,
  updateData: Partial<IOutfit>,
) => {
  return outfitRepo.updateOutfit(id, updateData);
};
```

**Code** - [OutfitRepository.ts excerpt](../backend/src/repositories/OutfitRepository.ts#L10)

```ts
export class OutfitRepository {
  async createOutfit(data: IOutfit) {
    return await OutfitModel.create(data);
  }

  async getAllOutfits() {
    return await OutfitModel.find().sort({createdAt: -1});
  }

  async getOutfitById(id: string) {
    return await OutfitModel.findOne(entityIdentifierFilter(id));
  }

  async updateOutfit(id: string, updateData: Partial<IOutfit>) {
    const {branch, ...rest} = updateData;
    const update: Record<string, unknown> = {};
    const set: Record<string, unknown> = {...rest};

    if (branch === "") {
      update.$unset = {branch: 1};
    } else if (branch !== undefined) {
      set.branch = branch;
    }

    if (Object.keys(set).length > 0) update.$set = set;
    if (Object.keys(update).length === 0) {
      return await OutfitModel.findById(id);
    }

    return await OutfitModel.findByIdAndUpdate(id, update, {
      new: true,
      runValidators: true,
    });
  }
```

### Store the shared model URL and variant sizes

The schema stores one model URL on the outfit and nests sizes beneath each color variant. Each size then supplies its own measurement fields.

**Code** - [OutfitModel.ts](../backend/src/models/OutfitModel.ts#L37)

```ts
    // All colors and sizes on this outfit share one GLB.
    modelURL: {
      type: String,
    },
    variants: [
      {
        color: {type: String, required: true},
        sizes: [
          {
            _id: false,
            size: {type: String, required: true},
            stock: {type: Number, required: true, default: 0},

```

### Store chest, bust, waist, and hip measurements

These fields store numeric measurements in inches for each size. Waist is used in AR fit alongside the shoulder measurement defined below.

**Code** - [OutfitModel.ts](../backend/src/models/OutfitModel.ts#L49)

```ts
            measurements: {
              chest: {
                type: Number,
                min: 0,
              },

              bust: {
                type: Number,
                min: 0,
              },

              waist: {
                type: Number,
                min: 0,
              },

              hips: {
                type: Number,
                min: 0,
              },

```

### Store shoulder, sleeve, and outfit measurements

These fields cover shoulders, sleeves, and outfit length, along with neck and inseam. The storefront reads the model URL and eligible size measurements in step 2.

**Code** - [OutfitModel.ts](../backend/src/models/OutfitModel.ts#L70)

```ts
              shoulder: {
                type: Number,
                min: 0,
              },

              sleeveLength: {
                type: Number,
                min: 0,
              },

              neck: {
                type: Number,
                min: 0,
              },

              inseam: {
                type: Number,
                min: 0,
              },

              outfitLength: {
                type: Number,
                min: 0,
              },
            },

            width_cm: {type: Number, required: false},
            height_cm: {type: Number, required: false},
          },
        ],
      },
    ],
```

[Next](2-open-try-on-and-start-camera.md)

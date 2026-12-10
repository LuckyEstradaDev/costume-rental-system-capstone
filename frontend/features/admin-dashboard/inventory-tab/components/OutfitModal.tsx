"use client";

import {useEffect, useRef, useState} from "react";
import {motion, useReducedMotion} from "framer-motion";
import {useNotification} from "@/components/ui/alert";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {Dialog} from "@/components/ui/dialog";
import {DiscardChangesDialog} from "@/components/DiscardChangesDialog";
import {isFormDirty} from "@/lib/form-dirty";
import {cn} from "@/lib/utils";
import {
  AdminDialogBody,
  AdminDialogContent,
  AdminDialogFooter,
  AdminDialogHeader,
} from "@/features/admin-dashboard/components/AdminDialog";

import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Textarea} from "@/components/ui/textarea";
import {Badge} from "@/components/ui/badge";
import {addOutfitService, updateOutfit} from "../services/outfitService";
import type {IOutfit, Variant} from "../types/IOutfit";
import {imageUploadService} from "@/services/imageUploadService";
import {modelUploadService} from "@/services/modelUploadService";
import {useOutfit} from "../hooks/useOutfit";
import ComboboxComponent from "@/components/Combobox";
import {
  Plus,
  Trash2,
  Palette,
  Ruler,
  PackagePlus,
  ImagePlus,
  Box,
  X,
  ChevronDown,
  ChevronUp,
  Building2,
  Tent,
} from "lucide-react";
import {
  COLORS,
  FABRIC_TYPES,
  SIZES,
  CATEGORIES,
  OUTFIT_BRANCH_LABELS,
  getColorValue,
} from "../constants/constants";

const branchCards = [
  {value: "main" as const, label: OUTFIT_BRANCH_LABELS.main, icon: Building2},
  {value: "stadium" as const, label: OUTFIT_BRANCH_LABELS.stadium, icon: Tent},
];

const defaultOutfit: IOutfit = {
  name: "",
  description: "",
  fabricType: "",
  branch: "main",
  category: "",
  variants: [],
  price: "",
  rentalPrice: "",
  imageURL: undefined,
  modelURL: undefined,
};

type OutfitSize = Variant["sizes"][number];
type DraftSize = OutfitSize & {rowKey: string};
type DraftVariant = Omit<Variant, "sizes"> & {rowKey: string; sizes: DraftSize[]};
type OutfitDraft = Omit<IOutfit, "variants"> & {variants: DraftVariant[]};

const emptyDraft: OutfitDraft = {...defaultOutfit, variants: []};

const newSize = (): DraftSize => ({
  rowKey: crypto.randomUUID(),
  size: "",
  stock: 0,
});

const sizeRank = (size: string) => {
  const index = SIZES.indexOf(size);
  return index === -1 ? SIZES.length : index;
};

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

export function OutfitModal() {
  const client = useQueryClient();

  const addOutfitMutation = useMutation({
    mutationFn: addOutfitService,
    onSuccess: () => client.invalidateQueries({queryKey: ["outfits"]}),
  });

  const updateOutfitMutation = useMutation({
    mutationFn: updateOutfit,
    onSuccess: () => client.invalidateQueries({queryKey: ["outfits"]}),
  });

  const {setModalOpen, isModalOpen, isEdit, outfit} = useOutfit();

  const [outfitFormData, setFormData] = useState<OutfitDraft>(emptyDraft);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDiscardPromptOpen, setIsDiscardPromptOpen] = useState(false);
  // Ref guard closes the window between the first click and the re-render that
  // actually disables the button, so a double submit can never start twice.
  const submittingRef = useRef(false);
  const [openMeasurementPanels, setOpenMeasurementPanels] = useState<
    Record<string, boolean>
  >({});
  const {notify} = useNotification();
  const reduceMotion = useReducedMotion();
  const [localImagePreview, setLocalImagePreview] = useState<string>();

  // `isSubmitting` covers the file-upload phase (which runs before any
  // mutation starts), the `isPending` flags cover the request itself.
  const isBusy =
    isSubmitting ||
    addOutfitMutation.isPending ||
    updateOutfitMutation.isPending;

  // The values the form was seeded with: the stored outfit while editing, an
  // empty draft while adding. Comparing against them tells us whether there
  // is anything worth keeping.
  const baselineOutfit = isEdit
    ? outfit
      ? {...defaultOutfit, ...outfit, branch: outfit.branch || "main"}
      : defaultOutfit
    : defaultOutfit;
  const isDirty = isFormDirty(toOutfit(outfitFormData), baselineOutfit);
  const image = outfitFormData.imageURL;
  const imagePreview = typeof image === "string" ? image : image ? localImagePreview : undefined;

  useEffect(() => {
    if (!(image instanceof File)) {
      setLocalImagePreview(undefined);
      return;
    }

    const url = URL.createObjectURL(image);
    setLocalImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const closeModal = () => {
    setModalOpen(false);
  };

  const handleCancel = () => {
    if (isBusy) return;
    if (isDirty) {
      setIsDiscardPromptOpen(true);
      return;
    }
    closeModal();
  };

  const handleDiscardChanges = () => {
    setIsDiscardPromptOpen(false);
    closeModal();
  };

  useEffect(() => {
    setOpenMeasurementPanels({});
    setIsDiscardPromptOpen(false);
    if (isModalOpen && isEdit && outfit) {
      setFormData({
        ...defaultOutfit,
        ...outfit,
        branch: outfit.branch || "main",
        variants: outfit.variants.map((variant) => ({
          ...variant,
          rowKey: crypto.randomUUID(),
          sizes: variant.sizes.map((size) => ({
            ...size,
            rowKey: crypto.randomUUID(),
          })),
        })),
      });
    } else {
      setFormData(emptyDraft);
    }
  }, [isEdit, isModalOpen, outfit]);

  const toggleMeasurementPanel = (key: string) => {
    setOpenMeasurementPanels((prev) => ({...prev, [key]: !prev[key]}));
  };

  const updateVariant = (variantKey: string, update: (variant: DraftVariant) => DraftVariant) => {
    setFormData((prev) => ({
      ...prev,
      variants: prev.variants.map((variant) =>
        variant.rowKey === variantKey ? update(variant) : variant,
      ),
    }));
  };

  const updateSize = (variantKey: string, sizeKey: string, update: (size: DraftSize) => DraftSize) => {
    updateVariant(variantKey, (variant) => ({
      ...variant,
      sizes: variant.sizes.map((size) => size.rowKey === sizeKey ? update(size) : size),
    }));
  };

  const handleValueChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const value = e.target.value;
    setFormData((prev) => ({...prev, [e.target.name]: value}));
  };

  const addVariant = () => {
    const variant = {rowKey: crypto.randomUUID(), color: "", sizes: [newSize()]};
    setFormData((prev) => ({...prev, variants: [...prev.variants, variant]}));
  };

  const handleAddSize = (variantKey: string) => {
    const size = newSize();
    updateVariant(variantKey, (variant) => ({...variant, sizes: [...variant.sizes, size]}));
  };

  const handleFilePicker = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    setFormData((prev) => ({...prev, imageURL: selectedFile}));
  };

  const handleModelFilePicker = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    setFormData((prev) => ({...prev, modelURL: selectedFile}));
  };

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
        description: "Unable to add outfit. Please try again.",
        variant: "error",
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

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
        description: "Unable to update outfit. Please try again.",
        variant: "error",
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDeleteVariant = (variantKey: string) => {
    setFormData((prev) => ({
      ...prev,
      variants: prev.variants.filter((variant) => variant.rowKey !== variantKey),
    }));
  };

  const handleDeleteSize = (variantKey: string, sizeKey: string) => {
    updateVariant(variantKey, (variant) => ({
      ...variant,
      sizes: variant.sizes.filter((size) => size.rowKey !== sizeKey),
    }));
  };

  return (
    <Dialog
      open={isModalOpen}
      onOpenChange={(open) => {
        if (!open && !isDiscardPromptOpen) handleCancel();
      }}
    >
      <AdminDialogContent width="3xl">
        {/* ── Header ── */}
        <AdminDialogHeader
          icon={PackagePlus}
          title={isEdit ? "Edit outfit" : "Add new outfit"}
          description={
            isEdit
              ? "Update the outfit details in your inventory."
              : "Fill in the details to add a new outfit to inventory."
          }
        />

        {/* ── Scrollable body ── */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (isEdit) {
              handleEdit();
            } else {
              handleSubmit();
            }
          }}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <AdminDialogBody>
            <div className="space-y-8">
              {/* Basic info */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold text-foreground">
                    Outfit Name
                  </Label>
                  <Input
                    name="name"
                    value={outfitFormData.name}
                    onChange={handleValueChange}
                    placeholder="e.g. Royal Barong Set"
                    className="rounded-lg border-border/60 bg-muted/30 focus-visible:bg-background"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold text-foreground">
                    Category
                  </Label>
                  <ComboboxComponent
                    items={CATEGORIES}
                    value={outfitFormData.category}
                    placeholder="Select category"
                    onChange={(val) =>
                      setFormData((prev) => ({...prev, category: val}))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold text-foreground">
                    Branch
                  </Label>
                  <div className="grid grid-cols-2 gap-3">
                    {branchCards.map(({value, label, icon: Icon}) => {
                      const selected = outfitFormData.branch === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            setFormData((prev) => ({...prev, branch: value}))
                          }
                          className={cn(
                            "flex flex-col items-center gap-1.5 rounded-xl border p-3 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                            selected
                              ? "border-primary bg-muted ring-1 ring-primary/40"
                              : "border-border bg-background hover:border-primary/40 hover:bg-muted",
                          )}
                        >
                          <span
                            className={cn(
                              "grid size-9 place-items-center rounded-full bg-muted",
                              selected && "bg-muted",
                            )}
                          >
                            <Icon
                              className={cn(
                                "size-4.5",
                                selected
                                  ? "text-primary"
                                  : "text-muted-foreground",
                              )}
                            />
                          </span>
                          <span className="text-xs font-semibold leading-tight text-foreground">
                            {label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Pricing */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold text-foreground">
                    Buying Price (₱)
                  </Label>
                  <Input
                    name="price"
                    type="number"
                    value={outfitFormData.price}
                    onChange={handleValueChange}
                    placeholder="0"
                    className="rounded-lg border-border/60 bg-muted/30 focus-visible:bg-background"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold text-foreground">
                    Rental Price(₱)
                  </Label>
                  <Input
                    name="rentalPrice"
                    type="number"
                    value={outfitFormData.rentalPrice}
                    onChange={handleValueChange}
                    placeholder="0"
                    className="rounded-lg border-border/60 bg-muted/30 focus-visible:bg-background"
                  />
                </div>
              </div>

              {/* Image upload */}
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-foreground">
                  Outfit image
                </Label>

                {/* Preview replaces the drop area once a file (or stored URL)
                    is present. Click the image to replace it. */}
                {imagePreview ? (
                  <div className="relative w-full overflow-hidden rounded-xl border border-border/60 bg-muted/20">
                    <label className="block cursor-pointer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imagePreview}
                        alt="Outfit preview"
                        className="h-56 w-full object-contain p-2 sm:h-64"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/0 text-xs font-semibold text-transparent transition-colors hover:bg-black/40 hover:text-white">
                        Click to replace image
                      </span>
                      <Input
                        onChange={handleFilePicker}
                        type="file"
                        accept="image/*"
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setFormData((prev) => ({...prev, imageURL: undefined}))
                      }
                      className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-black/50 text-white transition-colors hover:bg-black/70"
                      aria-label="Remove image"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ) : (
                  <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/60 bg-muted/20 px-4 py-6 text-center transition-colors hover:bg-muted/40">
                    <ImagePlus className="size-6 text-muted-foreground" />
                    <div>
                      <p className="text-base font-medium leading-relaxed text-primary">
                        Click to upload image
                      </p>
                      <p className="text-base text-muted-foreground leading-relaxed">
                        PNG, JPG, WEBP up to 10MB
                      </p>
                    </div>
                    <Input
                      onChange={handleFilePicker}
                      type="file"
                      accept="image/*"
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {/* 3D model upload */}
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-foreground">
                  3D Model (.glb)
                </Label>

                {/* The picked GLB replaces the drop area. Click the name to
                    replace it; a GLB can't preview as an image. */}
                {outfitFormData.modelURL ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-2">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <Box className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate text-sm font-medium text-foreground">
                        {outfitFormData.modelURL instanceof File
                          ? outfitFormData.modelURL.name
                          : outfitFormData.modelURL.toString().split("/").pop()}
                      </span>
                      <Input
                        onChange={handleModelFilePicker}
                        type="file"
                        accept=".glb,model/gltf-binary"
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setFormData((prev) => ({...prev, modelURL: undefined}))
                      }
                      className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                      aria-label="Remove 3D model"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ) : (
                  <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/60 bg-muted/20 px-4 py-6 text-center transition-colors hover:bg-muted/40">
                    <Box className="size-6 text-muted-foreground" />
                    <div>
                      <p className="text-base font-medium leading-relaxed text-primary">
                        Click to upload 3D model
                      </p>
                      <p className="text-base text-muted-foreground leading-relaxed">
                        GLB files only
                      </p>
                    </div>
                    <Input
                      onChange={handleModelFilePicker}
                      type="file"
                      accept=".glb,model/gltf-binary"
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-foreground">
                  Fabric Type
                </Label>
                <ComboboxComponent
                  items={FABRIC_TYPES}
                  value={outfitFormData.fabricType}
                  placeholder="Select Fabric Type"
                  onChange={(val) =>
                    setFormData((prev) => ({...prev, fabricType: val}))
                  }
                />
              </div>

              {/* Description */}
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-foreground">
                  Description
                </Label>
                <Textarea
                  name="description"
                  value={outfitFormData.description}
                  onChange={handleValueChange}
                  placeholder="Describe the outfit style, material, occasion…"
                  className="min-h-24 resize-none rounded-lg border-border/60 bg-muted/30 text-sm focus-visible:bg-background"
                />
              </div>

              {/* Variants */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-semibold text-foreground">
                    Variants
                  </Label>
                  <Badge variant="secondary" className="text-[11px]">
                    {outfitFormData.variants.length}{" "}
                    {outfitFormData.variants.length === 1
                      ? "variant"
                      : "variants"}
                  </Badge>
                </div>

                <div className="space-y-3">
                  {outfitFormData.variants.map((variant, variantIndex) => (
                    <div
                      key={variant.rowKey}
                      className="space-y-4 rounded-lg border border-border bg-background p-4"
                    >
                      {/* Variant header */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Palette className="size-3.5 text-muted-foreground" />
                          <span className="text-sm font-semibold text-foreground">
                            Variant {variantIndex + 1}
                          </span>
                          {variant.color && (
                            <span
                              className="size-3 rounded-full border border-foreground/40"
                              style={{
                                backgroundColor: getColorValue(variant.color),
                              }}
                            />
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDeleteVariant(variant.rowKey)}
                          className="size-8 shrink-0 rounded-lg text-muted-foreground hover:text-destructive"
                          aria-label="Delete variant"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>

                      {/* Color picker */}
                      <ComboboxComponent
                        items={COLORS}
                        value={variant.color}
                        placeholder="Color"
                        onChange={(val) =>
                          updateVariant(variant.rowKey, (current) => ({...current, color: val}))
                        }
                      />

                      {/* Sizes */}
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5">
                          <Ruler className="size-3 text-muted-foreground" />
                          <span className="text-sm font-medium text-foreground">
                            Sizes and stock
                          </span>
                        </div>

                        {[...variant.sizes]
                          .sort((a, b) => sizeRank(a.size) - sizeRank(b.size))
                          .map((size) => {
                            const isPanelOpen = Boolean(openMeasurementPanels[size.rowKey]);
                            const measurements = size.measurements ?? {};
                            const filledCount = MEASUREMENT_FIELDS.filter(
                              ({key}) =>
                                measurements[key] != null &&
                                (measurements[key] as number) > 0,
                            ).length;

                            return (
                              <motion.div
                                key={size.rowKey}
                                layout={reduceMotion === false ? "position" : false}
                                transition={{duration: 0.25, ease: "easeInOut"}}
                                className="space-y-2"
                              >
                                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_5rem_2.25rem] items-center gap-2 sm:flex sm:flex-wrap">
                                  <div className="min-w-0 flex-1">
                                    <ComboboxComponent
                                      items={SIZES}
                                      value={size.size}
                                      placeholder="Size"
                                      filter={variant.sizes
                                        .map((s) => s.size)
                                        .filter((s) => s !== size.size)}
                                      onChange={(value) =>
                                        updateSize(variant.rowKey, size.rowKey, (current) => ({
                                          ...current,
                                          size: value,
                                        }))
                                      }
                                    />
                                  </div>
                                  <Input
                                    placeholder="Stock"
                                    type="number"
                                    min={0}
                                    aria-label={size.size ? `Stock for ${size.size}` : "Stock"}
                                    value={size.stock}
                                    onChange={(event) => {
                                      const stock = Math.max(0, Number(event.target.value));
                                      updateSize(variant.rowKey, size.rowKey, (current) => ({...current, stock}));
                                    }}
                                    onFocus={(e) => e.target.select()}
                                    className="w-full rounded-lg border-border/60 bg-background text-sm sm:w-24"
                                  />

                                  {/* Measurements toggle button */}
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    aria-expanded={isPanelOpen}
                                    onClick={() => toggleMeasurementPanel(size.rowKey)}
                                    className="col-span-2 h-9 w-full shrink-0 justify-center gap-1.5 rounded-lg border-border/60 text-xs sm:col-span-auto sm:w-auto"
                                  >
                                    <Ruler className="size-3" />
                                    Measurements
                                    {filledCount > 0 && (
                                      <Badge
                                        variant="secondary"
                                        className="text-[10px] h-4 px-1"
                                      >
                                        {filledCount}
                                      </Badge>
                                    )}
                                    {isPanelOpen ? (
                                      <ChevronUp className="size-3" />
                                    ) : (
                                      <ChevronDown className="size-3" />
                                    )}
                                  </Button>

                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() =>
                                      handleDeleteSize(variant.rowKey, size.rowKey)
                                    }
                                    className="size-8 shrink-0 justify-self-end self-center rounded-lg text-muted-foreground hover:text-destructive"
                                    aria-label={size.size ? `Delete size ${size.size}` : "Delete size"}
                                  >
                                    <X className="size-3.5" />
                                  </Button>
                                </div>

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
                              </motion.div>
                            );
                          })}

                        {variant.sizes.length < SIZES.length && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleAddSize(variant.rowKey)}
                            className="h-8 gap-1.5 text-xs"
                          >
                            <Plus className="size-3" />
                            Add size
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <Button
                  type="button"
                  variant="outline"
                  className="w-full gap-2 text-sm font-medium"
                  onClick={addVariant}
                >
                  <Plus className="size-4" />
                  Add variant
                </Button>
              </div>
            </div>
          </AdminDialogBody>

          {/* ── Footer ── */}
          <AdminDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={handleCancel}
              disabled={isBusy}
            >
              Cancel
            </Button>
            <Button type="submit" className="gap-2" loading={isBusy}>
              {!isBusy && <PackagePlus className="size-4" />}
              {isBusy
                ? isEdit
                  ? "Saving changes…"
                  : "Adding outfit…"
                : isEdit
                  ? "Save changes"
                  : "Add outfit"}
            </Button>
          </AdminDialogFooter>
        </form>
      </AdminDialogContent>

      <DiscardChangesDialog
        open={isDiscardPromptOpen}
        onOpenChange={setIsDiscardPromptOpen}
        onDiscard={handleDiscardChanges}
        subject="outfit"
      />
    </Dialog>
  );
}

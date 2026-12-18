"use client";
import {FileUpload} from "@/components/FileUpload";

import {useEffect, useState} from "react";
import Cropper, {type Area, type Point} from "react-easy-crop";
import {Pencil, ZoomIn, ZoomOut} from "lucide-react";
import "react-easy-crop/react-easy-crop.css";

import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {UserAvatar} from "@/components/UserAvatar";
import {getCroppedImage} from "../utils/cropImage";

interface ProfilePictureEditorProps {
  file?: File | null;
  src?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  disabled?: boolean;
  canRemove: boolean;
  onChange: (change: {file: File | null; removed: boolean}) => void;
}

export function ProfilePictureEditor({
  file,
  src,
  firstName,
  lastName,
  disabled = false,
  canRemove,
  onChange,
}: ProfilePictureEditorProps) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [crop, setCrop] = useState<Point>({x: 0, y: 0});
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [isProcessing, setProcessing] = useState(false);

  useEffect(() => {
    if (!sourceUrl) {
      return;
    }

    return () => URL.revokeObjectURL(sourceUrl);
  }, [sourceUrl]);

  const resetCrop = () => {
    setSourceUrl(null);
    setError("");
    setCrop({x: 0, y: 0});
    setZoom(1);
    setCroppedAreaPixels(null);
  };

  const handleFileChange = (file: File | undefined) => {
    setError("");

    if (!file) {
      return;
    }

    setCrop({x: 0, y: 0});
    setZoom(1);
    setCroppedAreaPixels(null);
    setSourceUrl(URL.createObjectURL(file));
  };

  const handleApply = async () => {
    if (!sourceUrl || !croppedAreaPixels) {
      return;
    }

    setProcessing(true);
    setError("");

    try {
      const file = await getCroppedImage(sourceUrl, croppedAreaPixels);
      onChange({file, removed: false});
      resetCrop();
      setOpen(false);
    } catch {
      setError("Failed to crop the image. Please try again.");
    } finally {
      setProcessing(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (isProcessing) return;
        if (!nextOpen) resetCrop();
        setOpen(nextOpen);
      }}
    >
      <DialogTrigger asChild>
        <button type="button" aria-label="Edit profile picture" disabled={disabled}
          className="group relative inline-flex rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring enabled:cursor-pointer disabled:opacity-50">
          <UserAvatar size="lg" src={src} firstName={firstName} lastName={lastName} alt="" />
          <span aria-hidden="true" className="absolute inset-0 grid place-items-center rounded-full bg-black/55 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            <Pencil className="size-5" />
          </span>
        </button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg" showCloseButton={!isProcessing}>
        <DialogHeader>
          <DialogTitle>{sourceUrl ? "Adjust your profile picture" : "Edit profile picture"}</DialogTitle>
          <DialogDescription>
            {sourceUrl
              ? "Drag to reposition the image and use the slider to zoom."
              : "Choose a photo, then save your profile to apply the change."}
          </DialogDescription>
        </DialogHeader>

        {sourceUrl ? <>
          <div className="relative h-64 overflow-hidden rounded-lg bg-muted sm:h-80">
              <Cropper
                image={sourceUrl}
                crop={crop}
                zoom={zoom}
                aspect={1}
                cropShape="round"
                showGrid={false}
                onCropChange={setCrop}
                onZoomChange={setZoom}
                onCropComplete={(_, croppedArea) =>
                  setCroppedAreaPixels(croppedArea)
                }
              />
          </div>

          <div className="flex items-center gap-3">
            <ZoomOut className="size-4 shrink-0 text-muted-foreground" />
            <input
              aria-label="Zoom"
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
              className="w-full accent-primary"
            />
            <ZoomIn className="size-4 shrink-0 text-muted-foreground" />
          </div>

          {error && <p role="alert" className="text-destructive">{error}</p>}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={resetCrop}
              disabled={isProcessing}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleApply}
              loading={isProcessing}
              disabled={!croppedAreaPixels}
            >
              Apply
            </Button>
          </DialogFooter>
        </> : (
          <div className="space-y-2">
            <FileUpload label="Profile photo" disabled={disabled} files={file ? [file] : []}
              onChange={([next]) => handleFileChange(next)}
              onRemove={() => onChange({file: null, removed: false})} />
            {canRemove && !file && (
              <Button type="button" variant="ghost" size="sm" disabled={disabled}
                onClick={() => {
                  onChange({file: null, removed: true});
                  setOpen(false);
                }}>
                Remove
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

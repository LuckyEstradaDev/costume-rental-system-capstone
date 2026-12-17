"use client";
import {FileUpload} from "@/components/FileUpload";

import {useEffect, useState} from "react";
import Cropper, {type Area, type Point} from "react-easy-crop";
import {Trash2, ZoomIn, ZoomOut} from "lucide-react";
import "react-easy-crop/react-easy-crop.css";

import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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

  const closeCropDialog = () => {
    setSourceUrl(null);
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
      closeCropDialog();
    } catch {
      setError("Failed to crop the image. Please try again.");
    } finally {
      setProcessing(false);
    }
  };

  return (
    <>
      <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-center sm:text-left">
        <UserAvatar
          size="lg"
          src={src}
          firstName={firstName}
          lastName={lastName}
        />

        <div className="w-full min-w-0 flex-1 space-y-2">
          <FileUpload label="Profile photo" disabled={disabled} files={file ? [file] : []}
            onChange={([next]) => handleFileChange(next)}
            onRemove={() => onChange({file: null, removed: false})} />
          {canRemove && !file && (
            <Button type="button" variant="ghost" size="sm" disabled={disabled}
              onClick={() => onChange({file: null, removed: true})}>
              <Trash2 className="size-3.5" />
              Remove
            </Button>
          )}
        </div>
      </div>

      <Dialog
        open={Boolean(sourceUrl)}
        onOpenChange={(open) => {
          if (!open && !isProcessing) {
            closeCropDialog();
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Adjust your profile picture</DialogTitle>
            <DialogDescription>
              Drag to reposition the image and use the slider to zoom.
            </DialogDescription>
          </DialogHeader>

          <div className="relative h-64 overflow-hidden rounded-lg bg-muted sm:h-80">
            {sourceUrl ? (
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
            ) : null}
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
              onClick={closeCropDialog}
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
        </DialogContent>
      </Dialog>
    </>
  );
}

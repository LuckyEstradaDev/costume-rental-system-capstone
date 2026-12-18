"use client";

import Image from "next/image";
import {Box, CloudUpload, X} from "lucide-react";
import {useEffect, useState, useSyncExternalStore} from "react";
import {getProgress, subscribeProgress} from "@/services/fileUpload";

type Props = {
  label: string;
  files: (File | string)[];
  onChange: (files: File[]) => void;
  onRemove: (index: number) => void;
  model?: boolean;
  multiple?: boolean;
  disabled?: boolean;
  maxMB?: number;
};

async function validate(file: File, model: boolean, maxMB: number) {
  if (file.size > maxMB * 1024 * 1024) throw new Error(`Maximum file size is ${maxMB} MB.`);
  const bytes = new DataView(await file.slice(0, 20).arrayBuffer());
  if (model) {
    if (!/\.glb$/i.test(file.name) || bytes.byteLength < 20 ||
        bytes.getUint32(0, true) !== 0x46546c67 || bytes.getUint32(4, true) !== 2 ||
        bytes.getUint32(8, true) !== file.size || bytes.getUint32(16, true) !== 0x4e4f534a) {
      throw new Error("Choose a valid GLB 2.0 model (.glb).");
    }
    return;
  }
  const header = Array.from(new Uint8Array(bytes.buffer), (n) => n.toString(16).padStart(2, "0")).join("");
  const type = /\.jpe?g$/i.test(file.name) && header.startsWith("ffd8ff") ? "image/jpeg"
    : /\.png$/i.test(file.name) && header.startsWith("89504e470d0a1a0a") ? "image/png"
    : /\.webp$/i.test(file.name) && /^52494646.{8}57454250/.test(header) ? "image/webp" : "";
  if (!type || (file.type && file.type !== type)) throw new Error("Choose a JPG, PNG or WebP image.");
  const url = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    image.src = url;
    await image.decode();
  } catch {
    throw new Error("This image cannot be opened. Choose another photo.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function Thumbnail({file}: {file: File}) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const frame = requestAnimationFrame(() => setSrc(url));
    return () => {
      cancelAnimationFrame(frame);
      URL.revokeObjectURL(url);
    };
  }, [file]);
  return src ? <Image unoptimized src={src} alt="" width={44} height={44} className="size-11 rounded object-cover" /> : null;
}

function FileRow({file, model, disabled, remove}: {
  file: File | string; model: boolean; disabled: boolean; remove: () => void;
}) {
  const percent = useSyncExternalStore(subscribeProgress,
    () => typeof file === "string" ? 100 : getProgress(file), () => undefined);
  const name = typeof file === "string" ? file.split("?")[0].split("/").pop() : file.name;
  return (
    <div className="space-y-2 rounded-lg bg-muted/60 p-3 text-sm">
      <div className="flex items-center gap-3">
        {model ? <Box className="size-8 shrink-0 text-primary" /> :
          typeof file === "string" ? <Image unoptimized src={file} alt="" width={44} height={44} className="size-11 rounded object-cover" /> :
          <Thumbnail file={file} />}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium" title={name}>{name}</p>
          <p className="text-xs text-muted-foreground">
            {typeof file === "string" ? "Saved" : file.size < 1048576 ?
              `${Math.ceil(file.size / 1024)} KB` : `${(file.size / 1048576).toFixed(1)} MB`}
          </p>
        </div>
        <button type="button" disabled={disabled} onClick={remove} aria-label={`Remove ${name}`}
          className="rounded p-2 text-muted-foreground hover:text-destructive disabled:opacity-50"><X className="size-4" /></button>
      </div>
      {typeof file !== "string" && (percent === -1 ?
        <p role="alert" className="text-destructive">Upload failed. Try saving again.</p> :
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
            <div className="h-full rounded-full bg-primary motion-safe:transition-all" style={{width: `${percent ?? 0}%`}} />
          </div>
          {percent == null ? "Ready to upload" : `${percent}%`}
        </div>)}
    </div>
  );
}

export function FileUpload({label, files, onChange, onRemove, model = false,
  multiple = false, disabled = false, maxMB = 50}: Props) {
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [checking, setChecking] = useState(false);
  const busy = disabled || checking;
  async function select(selected: File[]) {
    if (busy || !selected.length) return;
    setError("");
    if (!multiple && selected.length > 1) return setError("Choose one file at a time.");
    setChecking(true);
    try {
      for (const file of selected) await validate(file, model, maxMB);
      onChange(selected);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not read this file. Try again.");
    } finally {
      setChecking(false);
    }
  }
  return (
    <div className="min-w-0 space-y-2">
      <label className={`relative flex min-h-36 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-3 py-5 text-center text-sm focus-within:ring-2 focus-within:ring-ring ${dragging ? "border-primary bg-secondary/15" : "border-primary/45 hover:bg-muted/50"}`}
        onDragOver={(event) => {event.preventDefault(); setDragging(!busy)}}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void select(Array.from(event.dataTransfer.files));
        }}>
        <CloudUpload aria-hidden className="size-9 text-primary" strokeWidth={1.5} />
        <span><span className="font-semibold underline underline-offset-2">{checking ? "Checking files…" : "Click to upload"}</span> or drag and drop</span>
        <span className="text-xs text-muted-foreground">{model ? "GLB only" : "JPG, PNG or WebP"}. Maximum {maxMB} MB per file.</span>
        <input type="file" aria-label={label} multiple={multiple} disabled={busy}
          accept={model ? ".glb" : "image/jpeg,image/png,image/webp"}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          onChange={(event) => {
            void select(Array.from(event.target.files ?? []));
            event.target.value = "";
          }} />
      </label>
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      {files.map((file, index) => <FileRow key={typeof file === "string" ? file : index}
        file={file} model={model} disabled={busy} remove={() => {setError(""); onRemove(index)}} />)}
    </div>
  );
}

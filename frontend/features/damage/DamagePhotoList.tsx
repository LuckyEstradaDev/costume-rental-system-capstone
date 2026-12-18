"use client";

import {useState} from "react";
import Image from "next/image";

function DamagePhoto({id, label, large}: {id: string; label: string; large?: boolean}) {
  const [unavailable, setUnavailable] = useState(false);
  const src = `/api/damage/photos/${encodeURIComponent(id)}`;
  if (unavailable) return <span className="text-sm text-muted-foreground">{label} unavailable</span>;
  return <a href={src} target="_blank" rel="noreferrer" aria-label={`Open ${label}`}>
    <Image src={src} alt={label} width={large ? 640 : 112} height={large ? 480 : 112} unoptimized
      onError={() => setUnavailable(true)}
      className={large ? "aspect-[4/3] w-full rounded-md border border-border bg-muted/30 object-contain"
        : "size-28 rounded-md border border-border object-cover"} />
  </a>;
}

export function DamagePhotoList({photos, label, large, sideBySide}: {
  photos: string[]; label: string; large?: boolean; sideBySide?: boolean;
}) {
  const layout = large ? (sideBySide ? "grid gap-3 sm:grid-cols-2" : "grid gap-3") : "flex flex-wrap gap-2";
  return <div className={layout}>
    {photos.map((id, index) => <DamagePhoto key={id} id={id} label={`${label} ${index + 1}`} large={large} />)}
  </div>;
}

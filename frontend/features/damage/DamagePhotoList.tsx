"use client";

import {useEffect, useRef} from "react";
import Image from "next/image";
import {useQuery} from "@tanstack/react-query";
import {api} from "@/lib/axios";

function DamagePhoto({id, label, large}: {id: string; label: string; large?: boolean}) {
  const query = useQuery({
    queryKey: ["damage-photo", id],
    queryFn: async () => (await api.get<Blob>(`/api/damage/photos/${id}`, {responseType: "blob"})).data,
    staleTime: Infinity,
    gcTime: 0,
  });
  const linkRef = useRef<HTMLAnchorElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!query.data) return;
    const photoUrl = URL.createObjectURL(query.data);
    if (linkRef.current) linkRef.current.href = photoUrl;
    if (imageRef.current) imageRef.current.src = photoUrl;
    return () => URL.revokeObjectURL(photoUrl);
  }, [query.data]);
  if (query.isError) return <span className="text-sm text-muted-foreground">Photo unavailable</span>;
  if (!query.data) return <span className="text-sm text-muted-foreground">Loading photo…</span>;
  return <a ref={linkRef} target="_blank" rel="noreferrer" aria-label={`Open ${label}`}>
    <Image ref={imageRef} src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" alt={label} width={large ? 640 : 112} height={large ? 480 : 112} unoptimized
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

"use client";

import Image, {type ImageProps} from "next/image";
import {useState} from "react";
import {getSafeOrderImageSrc, ORDER_FALLBACK_IMAGE} from "../utils/image";

export function OrderImage({src, alt, unoptimized, ...props}: Omit<ImageProps, "src" | "onError"> & {src?: string}) {
  const safeSrc = getSafeOrderImageSrc(src);
  const [failure, setFailure] = useState<{src: string; direct: boolean}>();
  const attempted = failure?.src === safeSrc ? failure : undefined;
  const showFallback = safeSrc === ORDER_FALLBACK_IMAGE || attempted?.direct === true;
  const loadDirectly = showFallback || Boolean(unoptimized || attempted);

  return (
    <Image
      {...props}
      alt={alt}
      src={showFallback ? ORDER_FALLBACK_IMAGE : safeSrc}
      unoptimized={loadDirectly}
      onError={showFallback ? undefined : () => setFailure({src: safeSrc, direct: loadDirectly})}
    />
  );
}

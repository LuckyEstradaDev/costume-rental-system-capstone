export const ORDER_FALLBACK_IMAGE = "/assets/business-logo/Colored-logo.png";

export const getSafeOrderImageSrc = (imageURL?: string) => {
  const src = imageURL?.trim();
  if (!src || src === "/assets/images/landing-page/suit.jpg") {
    return ORDER_FALLBACK_IMAGE;
  }

  if (src.startsWith("/") && !src.startsWith("//") && !src.includes("\\")) {
    return src;
  }

  try {
    const url = new URL(src);
    return url.protocol === "https:" && url.hostname === "res.cloudinary.com" ? src : ORDER_FALLBACK_IMAGE;
  } catch {
    return ORDER_FALLBACK_IMAGE;
  }
};

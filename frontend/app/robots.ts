import type {MetadataRoute} from "next";
import {SITE_URL} from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/api/outfits", "/api/packages", "/api/reviews", "/api/review"],
      disallow: [
        "/admin",
        "/dashboard/cart",
        "/dashboard/orders",
        "/dashboard/profile",
        "/dashboard/payment",
        "/login",
        "/register",
        "/forgot-password",
        "/api/",
        "/ar-viewport-test-local",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}

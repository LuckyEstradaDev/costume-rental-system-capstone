import type {MetadataRoute} from "next";
import {buildOutfitPath, buildPackagePath} from "@/lib/reference-path";
import {SITE_URL} from "@/lib/site-url";

// Generate the sitemap on request so builds can run without the catalog API.
export const revalidate = 0;

async function getCatalogEntries(
  endpoint: string,
  buildPath: (reference?: string | null) => string,
): Promise<MetadataRoute.Sitemap> {
  const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
  if (!backendUrl) return [];

  try {
    const response = await fetch(`${backendUrl.replace(/\/$/, "")}/api/${endpoint}`, {
      next: {revalidate: 3600},
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Catalog request failed (${response.status}).`);

    const records: unknown = await response.json();
    if (!Array.isArray(records)) return [];

    const entries: MetadataRoute.Sitemap = [];
    const catalog: unknown[] = records;
    for (const record of catalog) {
      if (!record || typeof record !== "object") continue;

      const reference = "referenceID" in record && typeof record.referenceID === "string"
        ? record.referenceID : undefined;
      const id = "_id" in record && typeof record._id === "string" ? record._id : undefined;
      const path = buildPath(reference) || buildPath(id);
      if (!path) continue;

      const updatedAt = "updatedAt" in record && typeof record.updatedAt === "string"
        ? new Date(record.updatedAt) : null;
      entries.push({
        url: `${SITE_URL}${path}`,
        ...(updatedAt && Number.isFinite(updatedAt.getTime()) ? {lastModified: updatedAt} : {}),
      });
    }

    return entries;
  } catch {
    console.warn(`Unable to load ${endpoint} for the sitemap.`);
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const publicPages = ["/", "/dashboard/browse", "/privacy", "/terms"];
  const [outfits, packages] = await Promise.all([
    getCatalogEntries("outfits", buildOutfitPath),
    getCatalogEntries("packages", buildPackagePath),
  ]);

  const entries = [
    ...publicPages.map((path) => ({url: `${SITE_URL}${path}`})),
    ...outfits,
    ...packages,
  ];

  return [...new Map(entries.map((entry) => [entry.url, entry])).values()];
}

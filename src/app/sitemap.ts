import type { MetadataRoute } from "next";
export const dynamic = "force-dynamic";
export default function sitemap(): MetadataRoute.Sitemap {
  if (process.env.PRIVATE_STAGING === "1") return [];
  return ["", "/privacy", "/terms", "/contact"].map((p) => ({
    url: (process.env.AUTH_BASE_URL || "http://localhost:3000") + p,
  }));
}

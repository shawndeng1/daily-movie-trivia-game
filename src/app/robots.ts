import type { MetadataRoute } from "next";
export const dynamic = "force-dynamic";
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/admin", "/recover"],
    },
    sitemap:
      (process.env.AUTH_BASE_URL || "http://localhost:3000") + "/sitemap.xml",
  };
}

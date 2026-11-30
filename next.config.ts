import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingExcludes: {
    "/**": ["./.data/**", "./.env*", "./.next-e2e/**", "./test-results/**"],
  },
  outputFileTracingIncludes: {
    "/api/**": ["./migrations/*.sql", "./src/data/catalog.json"],
  },
};
export default config;

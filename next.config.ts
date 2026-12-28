import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  output: "standalone",
  poweredByHeader: false,
  // Native code and WebAssembly that must be loaded from disk, not bundled.
  serverExternalPackages: ["occt-import-js", "manifold-3d", "sharp", "pg"],
  images: {
    localPatterns: [{ pathname: "/renders/**" }, { pathname: "/api/files/**" }],
    qualities: [75, 85],
    // How long browsers keep a resized picture. A design that is taken down is gone from them all within the hour.
    minimumCacheTTL: 3600,
  },
  // The rest of the content policy is set in src/proxy.ts, because it depends on runtime settings. An address that ends like a file does
  // not go through there, and may still answer with a page, so no page anywhere may be shown inside another site.
  headers: async () => [
    { source: "/:path*", headers: [{ key: "x-content-type-options", value: "nosniff" }, { key: "referrer-policy", value: "strict-origin-when-cross-origin" }, { key: "x-frame-options", value: "DENY" }] },
    { source: "/:dir(renders|img)/:path*", headers: [{ key: "cache-control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
  ],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

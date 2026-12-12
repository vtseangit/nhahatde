import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
    },
    // Keep preloaded Admin tabs responsive, while refreshing server data often
    // enough for order and payment changes to show promptly.
    staleTimes: {
      static: 30,
      dynamic: 0,
    },
  },
  transpilePackages: ["@nha-hat-de/shared"],
  cacheComponents: true,
  partialPrefetching: true,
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

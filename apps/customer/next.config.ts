import type { NextConfig } from "next";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseImagePattern = (() => {
  if (!supabaseUrl) return [];
  try {
    return [{
      protocol: "https" as const,
      hostname: new URL(supabaseUrl).hostname,
      pathname: "/storage/v1/object/**",
    }];
  } catch {
    return [];
  }
})();

const nextConfig: NextConfig = {
  transpilePackages: ["@nha-hat-de/shared"],
  images: { remotePatterns: supabaseImagePattern },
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

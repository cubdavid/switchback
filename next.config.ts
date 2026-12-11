import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Caption files (up to 2 MB) travel through a server action.
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  // Learner pages (/l and /t) load inside a Canvas page, and so do the LTI launch steps
  // (/api/lti), which run inside the LMS frame. Every other page refuses to load in a frame on
  // another site, which blocks clickjacking of the dashboard.
  async headers() {
    return [
      {
        source: "/((?!l/|t/|api/lti/).*)",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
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

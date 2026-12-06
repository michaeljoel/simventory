import type { NextConfig } from "next";

// Sent with every response. HSTS is left out until the site has HTTPS
// (OPERATIONS.md, Lesson 12): over plain HTTP, browsers ignore it anyway.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
];

const nextConfig: NextConfig = {
  // Don't advertise the framework in an X-Powered-By header.
  poweredByHeader: false,

  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },

  // Builds a self-contained server in .next/standalone (server.js plus only the
  // node_modules it needs). This is what goes in the production container.
  output: "standalone",

  // Load these from node_modules at runtime instead of bundling them, so they
  // are copied into .next/standalone/node_modules, where the migrate/seed
  // scripts below can import them too.
  serverExternalPackages: ["postgres", "drizzle-orm", "bcryptjs"],

  // The migrate/seed scripts aren't imported by the app, so the standalone
  // tracer wouldn't copy them (or the files they need) by itself. This keeps
  // `node scripts/migrate.mjs` and `node scripts/seed.mjs` working in the image.
  outputFileTracingIncludes: {
    "/api/health": [
      "./scripts/*.mjs",
      "./drizzle/**/*",
      "./node_modules/drizzle-orm/migrator.js",
      "./node_modules/drizzle-orm/postgres-js/migrator.js",
    ],
  },

  experimental: {
    agentFeedback: true,
  },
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

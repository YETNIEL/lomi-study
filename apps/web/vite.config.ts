import { rm } from "node:fs/promises";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import tailwindcss from "@tailwindcss/vite";

/**
 * Deletes the reference-only artwork from the build output.
 *
 * apps/web/public/assets/cert/original/ holds the extracted prototype PNGs
 * (the AASTU logo crest/watermark + the edge pattern) for reference while
 * porting the designs. They must NEVER be served or precached, so this
 * plugin removes the folder from dist/ in writeBundle — before
 * vite-plugin-pwa generates the service worker in closeBundle.
 */
function excludeReferenceArtwork(): Plugin {
  return {
    name: "lomi-study:exclude-reference-artwork",
    async writeBundle(options) {
      const outDir = options.dir ?? "dist";
      const target = path.join(outDir, "assets", "cert", "original");
      await rm(target, { recursive: true, force: true });
    },
  };
}

// lomi-study web — Vite config.
// - React + Tailwind v4 (CSS-based setup)
// - vite-plugin-pwa: installable app shell, offline for visited pages
// - Dev proxy: /api -> the api worker's server (default http://localhost:3001)
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    excludeReferenceArtwork(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: [
        "assets/fonts/NotoSansEthiopic.woff2",
        "assets/branding/crest.placeholder.svg",
      ],
      manifest: {
        name: "lomi-study",
        short_name: "Lomi Study",
        description:
          "Study platform for AASTU students — certificates, verification, and study tools.",
        start_url: "/",
        display: "standalone",
        background_color: "#eef0f4",
        theme_color: "#16233f",
        lang: "en",
        icons: [
          {
            src: "/icons/icon-192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "/icons/icon-512.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "/icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        // Belt-and-braces alongside excludeReferenceArtwork(): the
        // reference-only AASTU logo PNGs must never be precached.
        globIgnores: ["**/assets/cert/original/**"],
        navigateFallback: "/index.html",
        runtimeCaching: [
          {
            // Google Fonts stylesheets / font files (certificate typography).
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts",
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Public verify lookups: network first, fall back to cache.
            urlPattern: ({ url }) => url.pathname.startsWith("/api/v1/verify/"),
            handler: "NetworkFirst",
            options: {
              cacheName: "verify-api",
              expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: process.env.VITE_API_PROXY_TARGET ?? "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
  resolve: {
    // The pnpm store holds several vitest 5.1.2 copies (different peer
    // variants: otel, vite/esbuild, ...). Without this, a test file's
    // `import "vitest"` can resolve to a different copy than the CLI's,
    // so its describe/it bind to a runner instance whose `runner` was
    // never set -> "Cannot read properties of undefined (reading
    // 'config')" at the first describe. Dedupe forces one instance.
    dedupe: ["vitest"],
  },
});

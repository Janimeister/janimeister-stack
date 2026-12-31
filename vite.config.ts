import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { appDescription, appName } from "./shared/app.ts";

export default defineConfig(({ command, mode }) => {
  if (command === "build" && !["production", "staging"].includes(mode))
    throw new Error("Choose production or staging for builds.");
  return {
    // The site's content security policy blocks data URLs, even for small fonts.
    build: { assetsInlineLimit: 0 },
    plugins: [
      react(),
      {
        name: "treeni-shell",
        apply: "build",
        enforce: "post",
        generateBundle(_, bundle) {
          if (!bundle["index.html"]) return;
          const files = [
            // Not "/index.html", which Cloudflare redirects. Browsers refuse a
            // redirected answer from a service worker when a page opens.
            "/",
            "/mark.svg",
            "/manifest.webmanifest",
            "/treeni-192.png",
            "/treeni-512.png",
            ...Object.keys(bundle)
              .filter(
                (name) =>
                  name.startsWith("assets/") &&
                  (/\.(js|css)$/.test(name) || name.includes("-latin-")),
              )
              .map((name) => "/" + name),
          ];
          const source = readFileSync("sw.js", "utf8").replace(
            '["__FILES__"]',
            JSON.stringify(files),
          );
          const version = createHash("sha256")
            .update(source)
            .digest("hex")
            .slice(0, 16);
          this.emitFile({
            type: "asset",
            fileName: "sw.js",
            source: source.replace("__VERSION__", version),
          });
        },
      },
      tailwindcss(),
      cloudflare(),
      {
        name: "app-details",
        transformIndexHtml: () => [
          // Shown until the page sets its own title.
          { tag: "title", children: appName, injectTo: "head" },
          {
            tag: "meta",
            attrs: { name: "description", content: appDescription },
            injectTo: "head",
          },
        ],
      },
    ],
    server: { port: 5173, strictPort: true },
  };
});

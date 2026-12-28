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

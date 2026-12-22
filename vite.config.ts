import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { appName } from "./shared/app";

export default defineConfig(({ command, mode }) => {
  if (command === "build" && !["production", "staging"].includes(mode))
    throw new Error("Choose production or staging for builds.");
  return {
    plugins: [
      react(),
      tailwindcss(),
      cloudflare(),
      {
        // Shown until the page sets its own title.
        name: "app-title",
        transformIndexHtml: () => [
          { tag: "title", children: appName, injectTo: "head" },
        ],
      },
    ],
    server: { port: 5173, strictPort: true },
  };
});

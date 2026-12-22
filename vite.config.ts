import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig(({ command, mode }) => {
  if (command === "build" && !["production", "staging"].includes(mode))
    throw new Error("Choose production or staging for builds.");
  return {
    plugins: [react(), tailwindcss(), cloudflare()],
    server: { port: 5173, strictPort: true },
  };
});

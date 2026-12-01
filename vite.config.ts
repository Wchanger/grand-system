import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Relative asset paths so the build works on any host or sub-path (GitHub Pages, Netlify, Cloudflare Pages).
  base: "./",
  plugins: [react()],
  server: { port: 5173, host: true },
});

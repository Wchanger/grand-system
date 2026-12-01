import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Content-Security-Policy for production builds only (Vite's dev server needs inline scripts).
 * Allows: own scripts, Google Fonts, Firebase Auth/Firestore, Google profile photos,
 * YouTube embeds, and audio/video from any https URL the player adds to the Media Vault.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.googleusercontent.com https://www.gstatic.com",
  "media-src 'self' blob: https:",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseapp.com https://firebaseinstallations.googleapis.com https://www.google.com https:",
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com https://*.firebaseapp.com https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = (): Plugin => ({
  name: "grand-system-csp",
  apply: "build",
  transformIndexHtml(html) {
    return html.replace(
      "<head>",
      `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n    <meta name="referrer" content="strict-origin-when-cross-origin" />`,
    );
  },
});

export default defineConfig({
  // Relative asset paths so the build works on any host or sub-path (GitHub Pages, Netlify, Cloudflare Pages).
  base: "./",
  plugins: [react(), securityHeaders()],
  server: { port: 5173, host: true },
});

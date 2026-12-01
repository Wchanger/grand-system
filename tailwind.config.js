/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        obsidian: "#07090F",
        cyan: { neon: "#00F0FF" },
        gold: { neon: "#FFD700" },
        emerald: { neon: "#00FF88" },
        crimson: { neon: "#FF2A55" },
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
        display: ['"Space Grotesk"', "Inter", "sans-serif"],
        sans: ["Inter", "system-ui", "sans-serif"],
      },
      boxShadow: {
        "glow-cyan": "0 0 0 1px rgba(0,240,255,.35), 0 0 24px -4px rgba(0,240,255,.45)",
        "glow-gold": "0 0 0 1px rgba(255,215,0,.35), 0 0 24px -4px rgba(255,215,0,.45)",
        "glow-emerald": "0 0 0 1px rgba(0,255,136,.35), 0 0 24px -4px rgba(0,255,136,.45)",
        "glow-crimson": "0 0 0 1px rgba(255,42,85,.45), 0 0 28px -4px rgba(255,42,85,.6)",
      },
      keyframes: {
        scan: { "0%": { transform: "translateY(-100%)" }, "100%": { transform: "translateY(100%)" } },
        flicker: { "0%,100%": { opacity: "1" }, "50%": { opacity: ".55" } },
      },
      animation: {
        scan: "scan 6s linear infinite",
        flicker: "flicker 1.2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

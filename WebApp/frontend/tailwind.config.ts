import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // ISA-101-inspired: neutral greys for the process, colour reserved for abnormal states.
        plant: {
          bg: "#0d1117",
          panel: "#151b23",
          raised: "#1c2430",
          line: "#2a3441",
          muted: "#8b98a9",
          text: "#e6edf3",
        },
        lvl: {
          normal: "#3fb950",
          info: "#58a6ff",
          warning: "#f2b400",
          alarm: "#f85149",
          critical: "#ff2d2d",
        },
        series: { 1: "#338ced", 2: "#00a888", 3: "#9887ef" },
      },
      fontFamily: {
        sans: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica", "Arial", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
} satisfies Config;

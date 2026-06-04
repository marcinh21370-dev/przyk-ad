/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: "#1b4f8a", dark: "#0f3a6b", light: "#e8f0fb" },
        accent: "#2563eb",
      },
    },
  },
  plugins: [],
};

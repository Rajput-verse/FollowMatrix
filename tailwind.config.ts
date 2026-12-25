import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ig1: "#833ab4",
        ig2: "#fd1d1d",
        ig3: "#fcb045",
      },
    },
  },
  plugins: [],
};

export default config;

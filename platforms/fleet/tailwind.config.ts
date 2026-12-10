import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: '#0F2537', 50: '#EEF2F6', 100: '#DCE4EC', 700: '#1A3550', 900: '#0A1A28' },
        brand: { DEFAULT: '#1A3550', 600: '#0F2537' },
        sand: { DEFAULT: '#C89B6E' },
        clay: { DEFAULT: '#F7F3EE' },
        teal: { DEFAULT: '#F37021' },
        success: { DEFAULT: '#18A76B' },
        warning: { DEFAULT: '#F59E0B' },
        danger: { DEFAULT: '#E5484D' },
        canvas: '#F7F3EE',
      },
      fontFamily: { sans: ['"IBM Plex Sans Arabic"', 'Tajawal', 'system-ui', 'Segoe UI', 'Arial', 'sans-serif'] },
      boxShadow: { card: '0 1px 2px rgba(15,37,55,.06), 0 4px 14px rgba(15,37,55,.05)' },
    },
  },
  plugins: [],
} satisfies Config;

import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: '#142B45', 50: '#EEF3F8', 100: '#DCE6F0', 700: '#1B3A5C', 900: '#0E1F33' },
        brand: { DEFAULT: '#245B78', 600: '#1E4C65' },
        teal: { DEFAULT: '#159A92' },
        success: { DEFAULT: '#18A76B' },
        warning: { DEFAULT: '#F59E0B' },
        danger: { DEFAULT: '#E5484D' },
        canvas: '#F4F7FB',
      },
      fontFamily: { sans: ['Tajawal', 'system-ui', 'Segoe UI', 'Arial', 'sans-serif'] },
      boxShadow: { card: '0 1px 2px rgba(20,43,69,.06), 0 4px 14px rgba(20,43,69,.05)' },
    },
  },
  plugins: [],
} satisfies Config;

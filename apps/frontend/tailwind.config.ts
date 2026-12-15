import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          primary: 'var(--brand-primary)',
          secondary: 'var(--brand-secondary)',
          accent: 'var(--brand-accent)',
          headerBg: 'var(--brand-header-bg)',
          headerText: 'var(--brand-header-text)',
        },
      },
    },
  },
  plugins: [],
};

export default config;

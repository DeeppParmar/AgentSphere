import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        paper: '#faf9f6',
        surface: '#ffffff',
        raised: '#f3f1ec',
        ink: '#18181b',
        secondary: '#4b4b53',
        muted: '#5f5f67',
        accent: {
          DEFAULT: '#0f766e',
          hover: '#0d5f58',
          soft: '#f0fdfa',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;

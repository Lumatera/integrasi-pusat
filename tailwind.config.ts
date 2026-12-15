import type { Config } from 'tailwindcss';

const config: Config = {
  corePlugins: {
    preflight: false,
  },
  content: [
    './src/components/team-dea/**/*.{ts,tsx}',
    './src/app/(dash)/happiness/**/*.{ts,tsx}',
    './src/components/creative/**/*.{ts,tsx}',
    './src/app/(dash)/creative/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      spacing: {
        15: '3.75rem',
        18: '4.5rem',
        22: '5.5rem',
        26: '6.5rem',
        30: '7.5rem',
      },
      colors: {
        scentplus: {
          forest: '#133326',
          forestDark: '#0D261B',
          forestLight: '#1E4A38',
          mint: '#A7E97F',
          mintHover: '#95DF69',
          mintSoft: '#E5F8D8',
          sageBg: '#ECF2EB',
          canvas: '#F6F9F5',
          sageHeader: '#EAF2E8',
          sageBorder: '#E2EBE0',
          navy: '#133326',
          slate: '#1E4A38',
          orange: '#FF6500',
          dark: '#0D1F17',
          primary: '#133326',
          primaryHover: '#1E4A38',
          surface: '#F6F9F5',
          card: '#FFFFFF',
          border: '#E2EBE0',
        },
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
        '3xs': ['0.625rem', { lineHeight: '0.875rem' }],
      },
      boxShadow: {
        '2xs': '0 1px 2px 0 rgba(15, 23, 42, 0.04)',
        card: '0 2px 12px -2px rgba(15, 23, 42, 0.05), 0 1px 3px 0 rgba(15, 23, 42, 0.03)',
        'card-hover': '0 10px 25px -4px rgba(15, 23, 42, 0.08), 0 2px 6px -1px rgba(15, 23, 42, 0.04)',
      },
    },
  },
  plugins: [],
};

export default config;

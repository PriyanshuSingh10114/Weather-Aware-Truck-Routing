/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        hc: {
          navy: '#101C2C',
          'navy-soft': '#18283E',
          teal: '#0D9488',
          'teal-hover': '#0F766E',
          'teal-soft': '#F0FDFA',
          canvas: '#F8FAFC',
          surface: '#FFFFFF',
          border: '#E2E8F0',
          'border-strong': '#CBD5E1',
          muted: '#64748B',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'Geist',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'sans-serif',
        ],
      },
      boxShadow: {
        panel: '0 1px 2px 0 rgba(16, 28, 44, 0.05)',
        float: '0 8px 24px -4px rgba(16, 28, 44, 0.12), 0 2px 6px -1px rgba(16, 28, 44, 0.06)',
      },
    },
  },
  plugins: [],
};

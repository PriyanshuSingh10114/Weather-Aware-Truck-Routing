/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        hc: {
          bg: 'rgb(var(--hc-bg-rgb) / <alpha-value>)',
          surface: 'rgb(var(--hc-surface-rgb) / <alpha-value>)',
          elevated: 'rgb(var(--hc-elevated-rgb) / <alpha-value>)',
          text: 'rgb(var(--hc-text-rgb) / <alpha-value>)',
          muted: 'rgb(var(--hc-muted-rgb) / <alpha-value>)',
          border: 'rgb(var(--hc-border-rgb) / <alpha-value>)',
          'border-strong': 'rgb(var(--hc-border-strong-rgb) / <alpha-value>)',
          accent: 'rgb(var(--hc-accent-rgb) / <alpha-value>)',
          'accent-hover': 'rgb(var(--hc-accent-hover-rgb) / <alpha-value>)',
          'accent-soft': 'var(--hc-accent-soft)',
          'accent-ink': 'rgb(var(--hc-accent-ink-rgb) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: [
          'Manrope',
          'Geist',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'sans-serif',
        ],
      },
      boxShadow: {
        panel: '0 1px 2px 0 rgba(15, 23, 42, 0.05)',
        card: '0 1px 3px 0 rgba(15, 23, 42, 0.06), 0 1px 2px -1px rgba(15, 23, 42, 0.04)',
        float: '0 10px 25px -5px rgba(2, 6, 23, 0.16), 0 4px 10px -4px rgba(2, 6, 23, 0.08)',
      },
    },
  },
  plugins: [],
};

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        cupid: {
          indigo: '#24145E',
          deep: '#3B0764',
          purple: '#6D28D9',
          violet: '#7C3AED',
          magenta: '#C026D3',
          pink: '#EC4899',
          lavender: '#F5F0FF',
          blush: '#FDF2F8',
          gold: '#F5C542',
          amber: '#EAB308',
          sidebar: '#1E1646',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'sans-serif'],
      },
      boxShadow: {
        card: '0 8px 30px rgba(91, 33, 182, 0.08)',
        soft: '0 4px 18px rgba(109, 40, 217, 0.06)',
        btn: '0 8px 24px rgba(124, 58, 237, 0.32)',
        gold: '0 8px 24px rgba(245, 197, 66, 0.35)',
      },
    },
  },
  plugins: [],
};

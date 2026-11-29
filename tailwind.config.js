export default {
  content: [
    './index.html',
    './*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './utils/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#fdf6f4',
          100: '#fbece8',
          200: '#f6d5cc',
          300: '#efb3a2',
          400: '#e5673e',
          500: '#e5673e',
          600: '#d14d25',
          700: '#b54e2e',
          800: '#8c301a',
          900: '#722a19',
        },
      },
      fontFamily: {
        sans: ['FC Pride', 'Arial', 'sans-serif'],
      },
    },
  },
};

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
          400: '#da653e',
          500: '#da653e',
          600: '#b84a29',
          700: '#993c21',
          800: '#8c301a',
          900: '#722a19',
        },
        corporate: {
          canvas: '#f2f3f5',
          header: '#e0e5e9',
          line: '#a5afb9',
          input: '#747e89',
          ink: '#172029',
          muted: '#495767',
        },
        availability: {
          surface: '#dcf2e4',
          hover: '#cae9d6',
          border: '#447c5d',
          ink: '#165338',
        },
      },
      fontFamily: {
        sans: ['FC Pride', 'Arial', 'sans-serif'],
      },
    },
  },
};

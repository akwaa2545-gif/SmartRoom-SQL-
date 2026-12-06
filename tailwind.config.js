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
          header: '#edf1f5',
          line: '#e2e8ef',
          input: '#c6d0dc',
          field: '#fafbfd',
          ink: '#172029',
          muted: '#495767',
        },
        availability: {
          surface: '#def6eb',
          hover: '#d0f0e2',
          track: '#79c9ae',
          ink: '#165338',
        },
        timeline: {
          header: '#e8f6fa',
          line: '#dceef3',
          elapsed: '#fbfdfe',
          'elapsed-track': '#f1f6f8',
          'booked-track': '#70bcd5',
        },
      },
      boxShadow: {
        surface: '0 1px 3px rgb(23 32 41 / 6%)',
        popover: '0 4px 14px rgb(23 32 41 / 10%)',
      },
      fontFamily: {
        sans: ['FC Pride', 'Arial', 'sans-serif'],
      },
    },
  },
};

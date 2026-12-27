/** @type {import('tailwindcss').Config} */
const htScale = (prefix) =>
  Object.fromEntries(
    [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((stop) => [
      stop,
      `rgb(var(--ht-${prefix}${stop}) / <alpha-value>)`
    ])
  );

export default {
  darkMode: 'class',
  content: [
    './index.html',
    './index.tsx',
    './App.tsx',
    './components/**/*.{ts,tsx}',
    './hooks/**/*.{ts,tsx}',
    './services/**/*.{ts,tsx}',
    './config/**/*.{ts,tsx}',
    './utils/**/*.{ts,tsx}'
  ],
  theme: {
    extend: {
      // The active theme's own faces, so every font-sans and font-mono in the app follows it
      fontFamily: {
        sans: ['var(--ht-font-body)'],
        mono: ['var(--ht-font-mono)']
      },
      colors: {
        slate: htScale('s'),
        cyan: htScale('p'),
        teal: htScale('t'),
        amber: htScale('a'),
        sky: htScale('k'),
        // White button words read on it, and it reads as words on Day's paper
        emerald: { 600: '#047857', 700: '#065f46' }
      },
      opacity: {
        ...Object.fromEntries(Array.from({ length: 101 }, (_, i) => [String(i), (i / 100).toString()])),
        ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`0${i + 1}`, ((i + 1) / 100).toString()]))
      }
    }
  },
  plugins: []
};

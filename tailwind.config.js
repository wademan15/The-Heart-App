/** @type {import('tailwindcss').Config} */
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
      opacity: {
        ...Object.fromEntries(Array.from({ length: 101 }, (_, i) => [String(i), (i / 100).toString()])),
        ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`0${i + 1}`, ((i + 1) / 100).toString()]))
      }
    }
  },
  plugins: []
};

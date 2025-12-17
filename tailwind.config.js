/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        'neon-red': '#ff1f4b',
        'neon-green': '#00ff9d',
        'neon-gold': '#ffd700',
        'midnight': '#0a0a16',
        'deep-space': '#050508',
      },
      fontFamily: {
        sans: ['"Inter"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      animation: {
        'pulse-slow': 'pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'glow': 'glow 2s ease-in-out infinite alternate',
      },
      keyframes: {
        glow: {
          '0%': { boxShadow: '0 0 5px rgba(255, 31, 75, 0.2)' },
          '100%': { boxShadow: '0 0 20px rgba(255, 31, 75, 0.6), 0 0 10px rgba(255, 31, 75, 0.4)' },
        }
      }
    },
  },
  plugins: [],
}

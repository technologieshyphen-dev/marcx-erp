/** MARCX ERP design tokens — colours come from CSS variables so light/dark themes swap at runtime. */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        bg: v('bg'),
        surface: v('surface'),
        surface2: v('surface2'),
        ink: v('ink'),
        muted: v('muted'),
        line: v('line'),
        brand: { DEFAULT: v('brand'), soft: v('brand-soft'), ink: v('brand-ink') },
        accent: { DEFAULT: v('accent'), soft: v('accent-soft') },
        pos: v('pos'),
        neg: { DEFAULT: v('neg'), soft: v('neg-soft') },
        ok: { DEFAULT: v('ok'), soft: v('ok-soft') },
        warn: { DEFAULT: v('warn'), soft: v('warn-soft') },
        nav: { DEFAULT: v('nav'), ink: v('nav-ink'), muted: v('nav-muted'), hover: v('nav-hover') },
      },
      fontFamily: {
        sans: ['Plus Jakarta Sans', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        display: ['Sora', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      borderRadius: { xl: '14px', '2xl': '18px' },
      boxShadow: {
        card: '0 1px 2px #0f172a0a, 0 4px 16px -6px #0f172a14',
        lift: '0 10px 30px -10px #0f172a40',
        glow: '0 8px 24px -8px rgb(var(--brand) / .55)',
      },
      keyframes: {
        undo: { from: { transform: 'scaleX(1)' }, to: { transform: 'scaleX(0)' } },
        drawer: { '0%': { transform: 'translate(-100%)' }, to: { transform: 'none' } },
        'fade-in': { '0%': { opacity: '0' }, to: { opacity: '1' } },
        'fade-up': { '0%': { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'none' } },
        'slide-up': { '0%': { transform: 'translateY(100%)' }, to: { transform: 'none' } },
        'slide-in': { '0%': { transform: 'translate(100%)' }, to: { transform: 'none' } },
      },
      animation: {
        drawer: 'drawer .26s cubic-bezier(.2,.8,.2,1) both',
        'fade-in': 'fade-in .2s both',
        'fade-up': 'fade-up .28s cubic-bezier(.2,.8,.2,1) both',
        'slide-up': 'slide-up .28s cubic-bezier(.2,.8,.2,1) both',
        'slide-in': 'slide-in .28s cubic-bezier(.2,.8,.2,1) both',
      },
    },
  },
  plugins: [],
};

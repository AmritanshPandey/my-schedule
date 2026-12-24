/** @type {import('tailwindcss').Config} */

/**
 * Mirrors the web app's Tailwind v4 theme (app/globals.css `@theme`) on
 * NativeWind's Tailwind v3, so the class strings ported from the PWA resolve to
 * the same values here:
 *
 * - `green` AND `emerald` are both the brand ramp (#00A63E at 600), exactly as
 *   globals.css overrides them — Tailwind's stock emerald (#10B981) would make
 *   every progress bar and success state a different green from the PWA.
 * - The one type ladder (`text-label`, `text-caption`, ... `text-display`).
 * - Tailwind v4's radius scale (`rounded-sm` is 4px there, 2px in v3) plus the
 *   app's `rounded-pr-sm`.
 * - The weight ceiling: globals.css caps `font-bold`/`extrabold`/`black` at
 *   600 ("hierarchy comes from scale, color, and spacing rather than heavy
 *   type"), so they map to Geist SemiBold here too.
 * - The neutral ramp: globals.css tints it a breath toward the brand green
 *   (OKLCH chroma 0.002-0.006 at hue 165) and deepens the dark end; the hexes
 *   below are those values converted, so both apps share one near-black.
 *
 * Spacing needs no override: metro.config.js sets `inlineRem: 16`, the web's
 * root size, so `p-4` is 16px on both.
 */
const neutral = {
  50: '#F9FAFA',
  100: '#F4F5F5',
  200: '#E3E6E5',
  300: '#D1D5D3',
  400: '#9EA2A0',
  500: '#707472',
  600: '#4F5351',
  700: '#3D413F',
  800: '#242725',
  900: '#111513',
  950: '#060807',
};

const brandGreen = {
  50: '#F0FDF4',
  100: '#DCFCE7',
  200: '#B9F8CF',
  300: '#74E5A0',
  400: '#2FD46E',
  500: '#00C950',
  600: '#00A63E',
  700: '#008236',
  800: '#096B30',
  900: '#0C4F28',
  950: '#052E16',
};

module.exports = {
  darkMode: 'class',
  // packages/core included: its colorSystem/needsAttention helpers return
  // ready-made class strings (accentStyles, PLAN_NEUTRAL, ...), and a class
  // Tailwind never sees in `content` is never generated.
  content: ['./App.tsx', './src/**/*.{js,jsx,ts,tsx}', '../../packages/core/lib/**/*.ts'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      // The web's fonts (app/globals.css --font-sans / --font-mono), bundled
      // in ios/PlanRNative/Fonts and registered under UIAppFonts.
      fontFamily: {
        sans: ['Geist'],
        mono: ['Geist Mono'],
      },
      fontWeight: {
        bold: '600',
        extrabold: '600',
        black: '600',
      },
      // The 8-point ladder: 12, 14, 16, 20, 24 (then 32, 40, 48...). See DESIGN.md.
      fontSize: {
        micro: '12px',
        label: '12px',
        caption: '12px',
        body: '14px',
        bodylg: '14px',
        title: '16px',
        subtitle: '16px',
        lead: '20px',
        headline: '20px',
        display: '24px',
      },
      colors: {
        neutral,
        green: brandGreen,
        emerald: brandGreen,
        'momentum-green': '#00A63E',
        'momentum-green-accent': '#2FD46E',
        'streak-green': '#00C950',
        'green-pressed': '#008236',
        ink: '#060807',
        'ink-soft': '#111513',
        'surface-light': '#F0F3F2',
        'surface-dark': '#060807',
        'card-dark': '#111513',
        muted: '#737373',
        danger: '#FB2C36',
        'at-risk': '#E17100',
        info: '#155DFC',
      },
      borderRadius: {
        xs: '2px',
        sm: '4px',
        'pr-sm': '6px',
      },
      // Tailwind v4 accepts any integer opacity modifier (`bg-amber-500/12`);
      // v3 only knows its 5-step scale and silently emits nothing for the rest,
      // which left those surfaces transparent. Every integer, like v4.
      opacity: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [String(i), String(i / 100)])),
    },
  },
  plugins: [],
};

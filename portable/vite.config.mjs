import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import tailwind from '@tailwindcss/vite'

export default defineConfig({
  plugins: [tailwind()],
  // Tailwind is handled by the Vite plugin. Don't load the parent Next.js PostCSS config.
  css: { postcss: { plugins: [] } },
  resolve: {
    alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) },
    dedupe: ['react', 'react-dom'],
  },
  build: { target: ['safari16.4', 'chrome111'] },
})

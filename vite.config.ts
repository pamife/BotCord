import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import metadata from './package.json' with { type: 'json' }

export default defineConfig({
  plugins: [react(), tailwind()],
  define: { __APP_VERSION__: JSON.stringify(metadata.version) },
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  test: { environment: 'jsdom' },
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Keep light-dark() as written (not turned into media queries), so the
  // theme toggle can switch colours with color-scheme. Browsers from 2024 on.
  build: {
    cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'],
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
})

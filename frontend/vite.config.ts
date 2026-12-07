import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 750 },
  server: {
    host: '127.0.0.1',
    port: 5180,
    proxy: {
      '/api': process.env.API_URL ?? 'http://127.0.0.1:8010',
    },
  },
})

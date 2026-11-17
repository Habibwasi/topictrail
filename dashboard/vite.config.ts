import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Dev proxy so /v1 calls reach the local FastAPI server instead of the SPA fallback.
    proxy: { '/v1': 'http://localhost:8000' },
  },
})

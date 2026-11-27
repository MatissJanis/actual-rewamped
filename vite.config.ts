import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API's in-browser SQLite uses SharedArrayBuffer, which needs cross-origin isolation.
const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

export default defineConfig({
  plugins: [react()],
  server: { headers },
  preview: { headers },
})

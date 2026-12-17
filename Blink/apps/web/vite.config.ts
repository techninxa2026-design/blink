import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Defer feature JavaScript while retaining the shared stylesheet cascade.
  build: { manifest: true, cssCodeSplit: false },
})

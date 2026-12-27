import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// unique id per build; the app compares it with /version.json to detect a new deploy
const BUILD_ID = String(Date.now())
const versionFile = () => ({
  name: 'version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID }) })
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), versionFile()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  server: {
    host: true,
    port: 5173,
  },
  // Production optimizations for faster Vercel loads
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules/lucide-react')) return 'lucide';
          if (id.includes('node_modules/axios')) return 'axios';
        },
      },
    },
    // Reduce chunk size warning threshold
    chunkSizeWarningLimit: 600,
  },
})

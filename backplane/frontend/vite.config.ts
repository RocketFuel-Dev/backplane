import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// Dev server: localhost only by default; the API address comes from BACKPLANE_API_TARGET (scripts/dev.sh sets it).
const apiTarget = process.env.BACKPLANE_API_TARGET || 'http://127.0.0.1:3001'

// Libraries split into their own chunks, so an app update doesn't invalidate them.
const chunks: Record<string, string[]> = {
  vendor: ['react', 'react-dom', 'scheduler'],
  router: ['react-router', 'react-router-dom', 'cookie', 'set-cookie-parser'],
  query: ['@tanstack/react-query'],
  forms: ['react-hook-form', '@hookform/resolvers', 'zod'],
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "@shared": path.resolve(import.meta.dirname, "../shared"),
    },
  },
  server: {
    port: 3000,
    host: '127.0.0.1',
    hmr: {
      overlay: true, // Show errors in browser overlay
    },
    watch: {
      usePolling: true, // Better for Windows file watching
      interval: 1000,
      // Watch shared directory for changes to types and constants
      ignored: ['!**/node_modules/**', '!**/dist/**'],
    },
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: Object.entries(chunks).map(([name, packages]) => ({ name, test: new RegExp(`[\\\\/]node_modules[\\\\/](${packages.join('|')})[\\\\/]`) })),
        },
      },
    },
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      'react-hook-form',
      '@tanstack/react-query',
      'zod',
      'lucide-react',
      'reactflow',
      'd3',
    ],
  },
})

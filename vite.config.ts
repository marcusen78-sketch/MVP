import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'wasm-mime-plugin',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url && req.url.endsWith('.wasm')) {
            res.setHeader('Content-Type', 'application/wasm');
          }
          next();
        });
      }
    }
  ],
  assetsInclude: ['**/*.wasm', '**/*.task'],
  optimizeDeps: {
    exclude: ['@mediapipe/tasks-vision']
  },
  worker: {
    format: 'iife'
  }
})

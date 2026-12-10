import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  if (mode === 'production' && env.VITE_DEMO_MODE === 'true') {
    throw new Error('Refusing to build a production frontend with presentation data enabled.')
  }

  return {
    plugins: [react()],
    base: env.VITE_BASE_PATH || '/Thesis/',
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:5000',
          changeOrigin: true,
        },
      },
    },
    preview: {
      port: 4173,
    },
  }
})

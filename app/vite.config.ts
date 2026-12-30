import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { devApiTarget } from './server/dev-proxy.js'

export default defineConfig(({ command }) => ({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: command === 'serve'
      ? { '/api': devApiTarget(new URL('../.env', import.meta.url), process.env.PORT) }
      : undefined,
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/].*\.(?:m?js|cjs|ts|tsx)$/, priority: 30 },
            { name: 'flow-vendor', test: /node_modules[\\/](?:@xyflow|@dagrejs)[\\/].*\.(?:m?js|cjs|ts|tsx)$/, priority: 25 },
            { name: 'zod-vendor', test: /node_modules[\\/]zod[\\/].*\.(?:m?js|cjs|ts|tsx)$/, priority: 20 },
            { name: 'icons-vendor', test: /node_modules[\\/]lucide-react[\\/].*\.(?:m?js|cjs|ts|tsx)$/, priority: 15 },
          ],
        },
      },
    },
  },
}))

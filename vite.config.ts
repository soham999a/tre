import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    // Local-only same-origin bridge for the optional public quote adapter.
    // No credentials are sent; deployed static sites need their own proxy.
    proxy: {
      '/api/yahoo': {
        target: 'https://query1.finance.yahoo.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/yahoo/, ''),
      },
      // Local-only Data Ops helper (scripts/data-ops-server.mjs). Not deployed.
      '/api/data-ops': {
        target: 'http://127.0.0.1:3100',
        changeOrigin: true,
      },
    },
  },
});

import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  plugins: [react(), tailwindcss(), {
    name: 'read-only-api-preview',
    configureServer(server) {
      if (!process.env.RADIOTV_PREVIEW_API) return;
      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith('/api/') && !['GET', 'HEAD'].includes(req.method || '')) {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'В локальном просмотре запись отключена.' }));
          return;
        }
        next();
      });
    },
  }],
  server: {
    port: 5173,
    watch: { ignored: ['**/server/affiliate-links.json'] },
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/server/affiliate-links.json'],
    },
    proxy: {
      '/go/': {
        target: 'http://127.0.0.1:4321',
        headers: process.env.RADIOTV_PREVIEW_API ? { 'x-radiotv-preview': '1' } : {},
      },
      '/api/cabins/': 'http://127.0.0.1:4321',
      '/api': {
        target: process.env.RADIOTV_PREVIEW_API || 'http://127.0.0.1:4321',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'atoll-three': ['three'],
          'atoll-motion': ['gsap', 'gsap/ScrollTrigger', 'gsap/SplitText', 'lenis'],
        },
      },
    },
  },
});

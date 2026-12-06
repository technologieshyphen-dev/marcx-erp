import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

/** Serves the /api routes from server/app.js during `vite dev` and `vite preview`. */
function localApi() {
  const mount = (server) => {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url.startsWith('/api')) return next();
      const { handle } = await import('./server/app.js');
      return handle(req, res);
    });
  };
  return { name: 'marcx-local-api', configureServer: mount, configurePreviewServer: mount };
}

export default defineConfig(({ mode }) => {
  // Make .env values (GOOGLE_*, SESSION_SECRET, STORAGE, …) visible to the local API.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return {
    plugins: [react(), localApi()],
    build: {
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-') || id.includes('node_modules/victory')) return 'charts';
            if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react';
          },
        },
      },
    },
  };
});

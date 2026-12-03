import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    allowedHosts: ['.trycloudflare.com'],
    hmr: { clientPort: 443 },
  },
});

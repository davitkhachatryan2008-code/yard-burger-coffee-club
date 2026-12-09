import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // reachable from a phone/tablet on the same Wi-Fi for camera testing
    proxy: { '/api': 'http://localhost:4000', '/healthz': 'http://localhost:4000' },
  },
});

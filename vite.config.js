import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    allowedHosts: ['.monkeycode-ai.online']
  },
  worker: {
    format: 'es'
  },
  optimizeDeps: {
    include: ['monaco-editor']
  }
});

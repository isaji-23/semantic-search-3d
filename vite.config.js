import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // Transformers.js necesita SharedArrayBuffer para ejecutar WASM en paralelo.
    headers: {
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
  resolve: {
    alias: {
      // ort-web.min.js (entrada "browser" del paquete) tiene onnxruntime-common
      // como external de webpack — sin require() en el navegador, falla con
      // "registerBackend of undefined". ort.min.js es el bundle CDN autónomo
      // que incluye onnxruntime-common dentro, sin dependencias externas.
      'onnxruntime-web': 'onnxruntime-web/dist/ort.min.js',
    },
  },
  optimizeDeps: {
    // Excluir del pre-bundling de Vite — los módulos WASM no son compatibles
    exclude: ['@xenova/transformers'],
  },
});

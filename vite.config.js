import { defineConfig } from 'vite'

// base relativa para poder publicarlo en GitHub Pages sin romper los módulos.
export default defineConfig({
  base: './',
  server: {
    host: true,
    port: 5173,
  },
})

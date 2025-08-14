import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Base './' para que funcione en GitHub Pages sin ajustar nombre de repo.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'docs' }
})

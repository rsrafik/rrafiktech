import { defineConfig, type Plugin } from 'vite'
import { copyFileSync } from 'fs'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

/**
 * GitHub Pages answers any address it has no file for with 404.html. Making that a
 * copy of the app means old and mistyped addresses still start the site, and the
 * router (see routes.ts) sends them to the galaxy.
 */
function notFoundFallback(): Plugin {
  let outDir = 'dist'
  return {
    name: 'not-found-fallback',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      copyFileSync(path.join(outDir, 'index.html'), path.join(outDir, '404.html'))
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), notFoundFallback()],
  resolve: {
    alias: {
      // Alias @ to the src directory
      '@': path.resolve(__dirname, './src'),
    },
  },

  // File types to support raw imports. Never add .css, .tsx, or .ts files to this.
  assetsInclude: ['**/*.svg', '**/*.csv'],
})

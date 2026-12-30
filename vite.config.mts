import { defineConfig } from 'vite'
import pkg from './desktop/package.json' with { type:'json' }
import { readdirSync, statSync } from 'node:fs'

// Estimate portable package sizes without fetching the 39 originals on menu open.
const originalSizes = Object.fromEntries(readdirSync('extension/union')
  .filter(file => file.endsWith('.png')).sort()
  .map(file => ['union/' + file, statSync('extension/union/' + file).size]))

// One offline entry for both Electron and the unpacked extension. No runtime compiler.
export default defineConfig({
  publicDir: false,
  define: {
    __PAPERSAIL_ORIGINAL_SIZES__: JSON.stringify(originalSizes),
    __PAPERSAIL_VERSION__: JSON.stringify(pkg.version),
    __PAPERSAIL_CONNECTOR__: JSON.stringify(pkg.connector),
    __PAPERSAIL_CHANNEL__: JSON.stringify(pkg.channel),
    'process.env.NODE_ENV': JSON.stringify('production'),
    __VUE_OPTIONS_API__: false,
    __VUE_PROD_DEVTOOLS__: false,
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false
  },
  build: {
    lib: { entry: 'src/index.ts', formats: ['iife'], name: 'papersailCore', fileName: () => 'papersail.js' },
    target: 'chrome118',
    outDir: 'extension/generated',
    emptyOutDir: true,
    sourcemap: false
  }
})

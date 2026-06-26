#!/usr/bin/env node
import * as esbuild from 'esbuild'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { mkdir } from 'fs/promises'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const testSrcDir = join(__dirname, '../src')
const outputDir = join(__dirname, '../src/build')

await mkdir(outputDir, { recursive: true })

await esbuild.build({
  entryPoints: [join(testSrcDir, 'test-shim.mts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2021',
  outfile: join(outputDir, 'test-shim.bundle.js'),
  sourcemap: true,
  resolveExtensions: ['.mts', '.ts', '.js', '.mjs'],
  mainFields: ['module', 'main'],
  conditions: ['import', 'module', 'default'],
  define: { 'chrome': 'globalThis.chrome' }
})

console.log('test-shim bundle created')

import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  dts: false,
  inlineOnly: false,
  external: [
    /^@electric-sql\/pglite/,
    /^@node-rs\/jieba/,
    '@node-rs/jieba-darwin-arm64',
  ],
  // NOTICE: teleproto stays an external runtime dependency. It ships CommonJS
  // modules that require each other in cycles; inlined into this ESM bundle, the
  // cycles run in the wrong order and the CLI throws while initializing
  // (`require_runtime` is not initialized). Node's own CommonJS loader resolves
  // them, and teleproto's exports map covers every subpath the CLI imports.
  noExternal: [
    /^@tg-search\//,
  ],
  banner: { js: '#!/usr/bin/env node' },
})

import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  target: 'node22',
  platform: 'node',
  treeshake: true,
  unused: {
    depKinds: ['dependencies'],
  },
  shims: true,
  fixedExtension: true,
  sourcemap: true,
  inlineOnly: false,
  external: [
    'vue',
    '@node-rs/jieba',
    '@node-rs/jieba-darwin-arm64',
    '@electric-sql/pglite',
  ],
  // NOTICE: @tg-search/core is bundled, but its teleproto import must stay
  // external (see scripts/check-teleproto-external.mjs). tsdown keeps a package
  // external only when it is in this package's dependencies, so teleproto is
  // listed there even though only core imports it.
  noExternal: [
    '@tg-search/core',
    '@tg-search/common',
    '@tg-search/common/node',
    '@tg-search/bot',
  ],
})

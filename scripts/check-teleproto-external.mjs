import process from 'node:process'

import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

// Usage: node scripts/check-teleproto-external.mjs <dist directory>
//
// teleproto must stay an external runtime dependency of every Node bundle (the
// CLI and the server): its CommonJS modules require each other in cycles, and
// inlined into an ESM bundle they initialize out of order, so the bundle throws
// `Cannot access 'require_runtime' before initialization` on start. A package
// that bundles @tg-search/core must therefore list teleproto in its own
// dependencies, or tsdown inlines it.
const dist = resolve(process.argv[2] ?? 'dist')
const chunks = (await readdir(dist)).filter(name => name.endsWith('.mjs'))
if (chunks.length === 0)
  throw new Error(`No .mjs chunks in ${dist}`)

for (const name of chunks) {
  const code = await readFile(join(dist, name), 'utf8')
  if (/node_modules\/\.pnpm\/teleproto@/u.test(code))
    throw new Error(`${join(dist, name)} inlines teleproto sources; list teleproto in the package dependencies so it stays external`)
}

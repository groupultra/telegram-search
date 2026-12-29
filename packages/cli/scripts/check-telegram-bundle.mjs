import process from 'node:process'

import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

// teleproto must stay external (see tsdown.config.ts): its CommonJS modules
// require each other in cycles that only Node's CommonJS loader runs correctly.
const dist = join(process.cwd(), 'dist')
const chunks = (await readdir(dist)).filter(name => name.endsWith('.mjs'))
for (const name of chunks) {
  const code = await readFile(join(dist, name), 'utf8')
  if (/node_modules\/\.pnpm\/teleproto@/u.test(code))
    throw new Error(`CLI bundle chunk ${name} inlines teleproto sources; keep teleproto external`)
}

import process from 'node:process'

import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const watchdogModule = fileURLToPath(new URL('./read-watchdog.ts', import.meta.url))

/** Run a script in a fresh Node process, so a hard kill cannot take down the test runner. */
function runScript(body: string) {
  const script = `import { createReadWatchdog } from ${JSON.stringify(watchdogModule)}\n${body}`
  const startedAt = Date.now()
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', script], { encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL' })
  return { ...result, elapsedMs: Date.now() - startedAt }
}

describe('read watchdog', () => {
  it('ends a process whose main thread is starved past the read deadline', () => {
    // Issue #719: a starved event loop never ran the deadline timer or the SIGTERM listener.
    const result = runScript(`
      process.on('SIGTERM', () => {})
      createReadWatchdog({ graceMs: 100 }).arm(Date.now() + 200)
      for (;;) {}
    `)
    expect(result.signal).toBe('SIGKILL')
    expect(result.elapsedMs).toBeLessThan(10_000)
    expect(result.stderr).toContain('REQUEST_DEADLINE_EXCEEDED')
  })

  it('lets a finished read exit normally after disarm', () => {
    const result = runScript(`
      const watchdog = createReadWatchdog({ graceMs: 100 })
      watchdog.arm(Date.now() + 300)
      watchdog.disarm()
      const until = Date.now() + 800
      while (Date.now() < until) {}
      process.stdout.write('done')
    `)
    expect(result.signal).toBeNull()
    expect(result.status).toBe(0)
    expect(result.stdout).toBe('done')
  })

  it('does not keep an idle process alive', () => {
    const result = runScript(`
      createReadWatchdog().arm(Date.now() + 60_000)
    `)
    expect(result.status).toBe(0)
    expect(result.elapsedMs).toBeLessThan(10_000)
  })

  it('keeps the first deadline when armed again', () => {
    const result = runScript(`
      const watchdog = createReadWatchdog({ graceMs: 100 })
      watchdog.arm(Date.now() + 200)
      watchdog.arm(Date.now() + 60_000)
      for (;;) {}
    `)
    expect(result.signal).toBe('SIGKILL')
    expect(result.elapsedMs).toBeLessThan(10_000)
  })
})

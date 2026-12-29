import { Worker } from 'node:worker_threads'

export interface ReadWatchdog {
  /** Start the countdown for a read with this absolute deadline. Later calls keep the first deadline. */
  arm: (deadlineAt: number) => void
  /** Stop the countdown once the command has finished, including runtime shutdown. Safe to call repeatedly. */
  disarm: () => void
}

const DEFAULT_GRACE_MS = 15_000

// Runs on its own thread, so its timer fires even while the main thread is busy.
// A worker cannot call process.exit() for the whole process, and a SIGTERM would
// queue behind the CLI's own listener on the starved main loop, so it uses SIGKILL.
// getBuiltinModule() works whether the worker inherits CommonJS or --input-type=module.
const WORKER_SOURCE = `
const { writeSync } = process.getBuiltinModule('node:fs')
const { workerData } = process.getBuiltinModule('node:worker_threads')
setTimeout(() => {
  writeSync(2, 'REQUEST_DEADLINE_EXCEEDED: read did not finish within its deadline plus a ' + workerData.graceMs + ' ms grace period; terminating\\n')
  process.kill(process.pid, 'SIGKILL')
}, Math.max(0, workerData.killAt - Date.now()))
`

/**
 * Hard-stops the CLI process when a read outlives its deadline by `graceMs`.
 *
 * Read deadlines and SIGINT/SIGTERM cancellation work cooperatively on the main
 * event loop. Registering a signal listener also turns off Node's default exit
 * on that signal. If a synchronous section (a long PGlite query, a microtask
 * chain that never yields) starves the loop, neither the deadline timer nor the
 * listener ever runs, and the process stays alive and busy indefinitely.
 *
 * The countdown runs on a worker thread, which is only started when a read is
 * armed. The worker is unref'd, so it never keeps an otherwise finished process alive.
 */
export function createReadWatchdog(options: { graceMs?: number } = {}): ReadWatchdog {
  const graceMs = options.graceMs ?? DEFAULT_GRACE_MS
  let worker: Worker | undefined
  let disarmed = false
  return {
    arm(deadlineAt) {
      if (worker || disarmed)
        return
      worker = new Worker(WORKER_SOURCE, { eval: true, workerData: { killAt: deadlineAt + graceMs, graceMs } })
      worker.unref()
    },
    disarm() {
      disarmed = true
      void worker?.terminate()
      worker = undefined
    },
  }
}

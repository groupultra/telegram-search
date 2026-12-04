import { describe, expect, it } from 'vitest'

import { formatArchiveSpan, formatDurationCompact } from '../archive-status'

describe('archive-status formatters', () => {
  it('formats server uptime compactly across seconds, minutes, hours, and days', () => {
    expect(formatDurationCompact(null)).toBe('')
    expect(formatDurationCompact(-5)).toBe('')
    expect(formatDurationCompact(42)).toBe('42s')
    expect(formatDurationCompact(60 * 14)).toBe('14m')
    expect(formatDurationCompact(60 * 60 * 6 + 60 * 25)).toBe('6h 25m')
    expect(formatDurationCompact(60 * 60 * 24 * 4 + 60 * 60 * 12)).toBe('4d 12h')
  })

  it('formats archive span cleanly with Now for recent timestamps', () => {
    expect(formatArchiveSpan(null, null)).toBe('—')
    const nowSec = Math.floor(Date.now() / 1000)
    const oldSec = Math.floor(Date.UTC(2021, 2, 15) / 1000)
    expect(formatArchiveSpan(oldSec, nowSec - 3600)).toBe('2021.03 — Now')
    const olderEnd = Math.floor(Date.UTC(2023, 10, 1) / 1000)
    expect(formatArchiveSpan(oldSec, olderEnd)).toBe('2021.03 — 2023.11')
  })
})

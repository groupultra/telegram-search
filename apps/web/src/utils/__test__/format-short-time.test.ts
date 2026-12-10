import { describe, expect, it } from 'vitest'

import { formatShortTime } from '../format-short-time'

describe('formatShortTime', () => {
  it('formats same-day timestamps as HH:MM without seconds', () => {
    const now = new Date()
    now.setHours(17, 38, 42, 0)
    expect(formatShortTime(now)).toBe('17:38')
  })

  it('formats yesterday using the provided label', () => {
    const y = new Date()
    y.setDate(y.getDate() - 1)
    expect(formatShortTime(y, { yesterdayLabel: 'Yesterday' })).toBe('Yesterday')
    expect(formatShortTime(y, { yesterdayLabel: '昨天' })).toBe('昨天')
  })

  it('formats previous year timestamps with year', () => {
    const prev = new Date(2024, 11, 3, 10, 0, 0)
    expect(formatShortTime(prev)).toBe('2024.12.03')
  })
})

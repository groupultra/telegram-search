import { describe, expect, it } from 'vitest'

import { getAvatarToneIndex, getAvatarToneStyle } from '../avatar-tone'

describe('avatar-tone', () => {
  it('returns deterministic tone indexes within 0..7', () => {
    const first = getAvatarToneIndex(10023456)
    const second = getAvatarToneIndex('10023456')

    expect(first).toBe(second)
    expect(first).toBeGreaterThanOrEqual(0)
    expect(first).toBeLessThan(8)
  })

  it('distributes distinct chat seeds across multiple palette tones', () => {
    const seeds = ['Design Team', 'Ayaka', 'Rust 中文社区', 'Telegram Search Dev', 'Hacker News', 'Vue.js Developers']
    const uniqueTones = new Set(seeds.map(seed => getAvatarToneIndex(seed)))

    expect(uniqueTones.size).toBeGreaterThanOrEqual(3)
  })

  it('builds CSS variable pairs for background and foreground', () => {
    const style = getAvatarToneStyle('RainbowBird')

    expect(style.backgroundColor).toMatch(/^var\(--avatar-[0-7]-bg\)$/)
    expect(style.color).toMatch(/^var\(--avatar-[0-7]-fg\)$/)
  })
})

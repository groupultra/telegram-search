const AVATAR_TONE_COUNT = 8

/**
 * Deterministically maps an entity ID or display name into one of 8 gradient
 * avatar tones (`--avatar-0-bg/fg` .. `--avatar-7-bg/fg`).
 */
export function getAvatarToneIndex(seed: string | number | undefined): number {
  const input = String(seed ?? '').trim()
  if (!input)
    return 0

  let hash = 2166136261
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }

  return (hash >>> 0) % AVATAR_TONE_COUNT
}

export function getAvatarToneStyle(seed: string | number | undefined): {
  background: string
  color: string
} {
  const idx = getAvatarToneIndex(seed)
  return {
    // `background`, not `backgroundColor`: the tone tokens are gradients.
    background: `var(--avatar-${idx}-bg)`,
    color: `var(--avatar-${idx}-fg)`,
  }
}

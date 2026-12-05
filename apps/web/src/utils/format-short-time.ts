/**
 * Unified compact timestamp formatter across the entire application.
 * - Today: "17:38" (never seconds)
 * - Yesterday: localized yesterday label
 * - Same year: "Dec 3" / "12月3日" / "12월 3일"
 * - Previous years: "2025.12.03"
 */
export function formatShortTime(
  input: number | Date | string | null | undefined,
  options: { locale?: string, yesterdayLabel?: string } = {},
): string {
  if (input == null)
    return ''

  const date = input instanceof Date
    ? input
    : typeof input === 'number'
      ? new Date(input > 1e12 ? input : input * 1000)
      : new Date(input)

  if (Number.isNaN(date.getTime()))
    return ''

  const now = new Date()
  const sameDay = date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate()

  if (sameDay) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }

  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const isYesterday = date.getFullYear() === yesterday.getFullYear()
    && date.getMonth() === yesterday.getMonth()
    && date.getDate() === yesterday.getDate()

  if (isYesterday) {
    return options.yesterdayLabel || 'Yesterday'
  }

  const locale = options.locale || 'en'
  if (date.getFullYear() === now.getFullYear()) {
    if (locale.startsWith('zh')) {
      return `${date.getMonth() + 1}月${date.getDate()}日`
    }
    if (locale.startsWith('ko')) {
      return `${date.getMonth() + 1}월 ${date.getDate()}일`
    }
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }

  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
}

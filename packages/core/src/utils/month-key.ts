const monthFormatters = new Map<string, Intl.DateTimeFormat>()
const dayFormatters = new Map<string, Intl.DateTimeFormat>()

function monthFormatterFor(timeZone: string): Intl.DateTimeFormat {
  const cached = monthFormatters.get(timeZone)
  if (cached)
    return cached

  const formatter = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  })
  monthFormatters.set(timeZone, formatter)
  return formatter
}

function dayFormatterFor(timeZone: string): Intl.DateTimeFormat {
  const cached = dayFormatters.get(timeZone)
  if (cached)
    return cached

  const formatter = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  dayFormatters.set(timeZone, formatter)
  return formatter
}

export function monthKey(timestamp: number, timeZone: string): string {
  const parts = monthFormatterFor(timeZone).formatToParts(new Date(timestamp * 1000))
  const year = parts.find(part => part.type === 'year')?.value
  const month = parts.find(part => part.type === 'month')?.value

  if (!year || !month)
    throw new Error(`Failed to format month in time zone ${timeZone}`)

  return `${year}-${month}`
}

export function dayKey(timestamp: number, timeZone: string): string {
  const parts = dayFormatterFor(timeZone).formatToParts(new Date(timestamp * 1000))
  const year = parts.find(part => part.type === 'year')?.value
  const month = parts.find(part => part.type === 'month')?.value
  const day = parts.find(part => part.type === 'day')?.value

  if (!year || !month || !day)
    throw new Error(`Failed to format day in time zone ${timeZone}`)

  return `${year}-${month}-${day}`
}

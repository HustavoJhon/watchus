const shortDate = new Intl.DateTimeFormat('es-ES', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
})

/** Formats an ISO timestamp as a short Spanish date (e.g. «03 sep 2026»). */
export function formatShortDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return shortDate.format(date)
}

/** Human-friendly relative label for recent timestamps (activity feed). */
export function formatRelativeTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const diffMs = Date.now() - date.getTime()
  const minutes = Math.round(diffMs / 60_000)
  if (minutes < 1) return 'ahora mismo'
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  return formatShortDate(iso)
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** A date as the `yyyy-mm-dd` value of an `<input type="date">`, local time. */
export function toDateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Local calendar day of an ISO timestamp, for a date input (or '' if invalid). */
export function isoToDateInputValue(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : toDateInputValue(date)
}

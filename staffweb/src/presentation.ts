export function publicationLabel(revision: number | null, rowCount: number | null) {
  if (revision === null) return 'No list published'
  if (rowCount === 0) return 'Published list has no rows'
  return `Revision ${revision}`
}

export function label(code: string) {
  const words = code.replace(/[_-]/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function dateTime(value: string, timeZone: string) {
  // A booking date is already a local calendar day. Only timestamps need conversion.
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  const date = new Date(dayOnly ? value + 'T00:00:00Z' : value)
  if (Number.isNaN(date.valueOf())) return value
  const zone = dayOnly ? 'UTC' : timeZone
  const day = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: zone,
  }).format(date)
  if (dayOnly) return day
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(date)
  return day + ', ' + time
}

export function importProblem(problem: { code: string; record?: number }) {
  const meanings: Record<string, string> = {
    invalid_interval: 'End time must follow start time',
    source_conflict: 'The source reused a file ID or revision for different data',
    older_revision: 'A newer revision was already published',
  }
  const detail = ` (${problem.record ? `record ${problem.record}, ` : ''}${label(problem.code)})`
  const message = meanings[problem.code]
  if (!message) return `The export did not pass validation${detail}.`
  return `${message}${problem.record ? ` (record ${problem.record})` : ''}.`
}

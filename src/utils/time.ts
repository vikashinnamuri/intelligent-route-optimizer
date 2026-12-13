export type PlanTimeZone = 'Asia/Kolkata'

export function localTime(date: Date, zone?: PlanTimeZone) {
  const shift = zone === 'Asia/Kolkata' ? 330 : -date.getTimezoneOffset()
  return new Date(date.getTime() + shift * 60000).toISOString().slice(0, 16)
}

export function planTime(value: string, zone?: PlanTimeZone) {
  if (/T.*(?:Z|[+-]\d\d:\d\d)$/.test(value)) return Date.parse(value)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return NaN
  const time = Date.parse(value + (zone === 'Asia/Kolkata' ? '+05:30' : ''))
  return Number.isFinite(time) && localTime(new Date(time), zone) === value ? time : NaN
}

export function defaultDeparture(zone?: PlanTimeZone, now = Date.now()) {
  return localTime(new Date(now + 10 * 60000), zone)
}

export function formatPlanTime(timestamp: number, zone?: PlanTimeZone) {
  return new Date(timestamp).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone
  })
}

import type {Plan, Point} from '../types'

export function validAddress(address: string) {
  return address.trim().length >= 4 && /[\p{L}\p{N}]/u.test(address)
}
export function validPoint(point: Point | undefined): point is Point {
  return !!point && point.every(Number.isFinite) && Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180
}
export function validatePlan(plan: Plan) {
  if (plan.stops.length < 1 || plan.stops.length > 10) return 'Enter 1–10 destinations.'
  if (!Number.isFinite(Date.parse(plan.departure))) return 'Enter a valid departure date and time.'
  if (plan.fixedEnd && !plan.stops.some(stop => stop.id === plan.fixedEnd)) return 'Select an existing final stop.'
  if (plan.fixedEnd && plan.returnToStart) return 'Choose either a fixed final stop or a return to start.'
  const seen = new Set<string>()
  for (const place of [plan.start, ...plan.stops]) {
    if (!validAddress(place.address)) return 'Enter a complete address for every location.'
    if (!validPoint(place.point)) return 'Confirm a location or enter valid coordinates for every address.'
    const key = place.point.map(number => number.toFixed(5)).join(',')
    if (seen.has(key)) return 'Duplicate destinations or starting coordinates are not allowed.'
    seen.add(key)
  }
  for (const stop of plan.stops) {
    if (!Number.isFinite(stop.minutes) || stop.minutes < 0 || stop.minutes > 1440) return 'Service time must be 0–1440 minutes.'
    if ([stop.ready, stop.deadline].some(value => value && !Number.isFinite(Date.parse(value)))) return 'Enter valid stop time windows.'
    if (stop.ready && stop.deadline && Date.parse(stop.ready) > Date.parse(stop.deadline)) return 'A stop cannot open after its deadline.'
  }
  return ''
}

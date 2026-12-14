export type PlanTimeZone = 'Asia/Kolkata'

export function formatPlanTime(timestamp: number, zone?: PlanTimeZone) {
  return new Date(timestamp).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone
  })
}

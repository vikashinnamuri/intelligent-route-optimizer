import {metrics, priorityValue} from '../types'
import type {Candidate, Metric, Timeline, Weights} from '../types'
export function normalizeWeights(weights: Weights): Weights {
  const sum = metrics.reduce((total,metric) => total+Math.max(0,weights[metric]||0),0)
  return Object.fromEntries(metrics.map(metric => [metric,sum ? Math.max(0,weights[metric]||0)/sum : 1/metrics.length])) as Weights
}
export function priorityPenalty(timeline: Timeline[], start: number) {
  const importance = timeline.reduce((sum,item) => sum+priorityValue[item.stop.priority],0)
  return timeline.reduce((sum,item) => sum+priorityValue[item.stop.priority]*(item.arrival-start+4*item.late)/60000,0)/Math.max(1,importance)
}
export function comparableScores(routes: Candidate[], weights: Weights) {
  const w = normalizeWeights(weights)
  const currency = routes[0]?.toll?.currency
  const values = (route: Candidate): Record<Metric,number|null> => ({
    duration:route.elapsed, // Travel duration already includes all provider-reported delay.
    traffic:route.legs.length && route.legs.every(l => l.leg.delay!==null && l.leg.noTraffic!==null && !l.leg.coarseTraffic)
      ? Math.max(...route.legs.map(l => (l.leg.delay ?? 0)/Math.max(1,l.leg.seconds))) : null,
    distance:route.distance,toll:currency && route.toll?.currency===currency ? route.toll.amount : null,
    weather:route.weatherComplete ? route.weather : null,priority:route.priority
  })
  const all = routes.map(values)
  const common = metrics.filter(metric => w[metric]>0 && all.every(row => row[metric]!==null && Number.isFinite(row[metric])))
  const coverage = common.reduce((sum,metric) => sum+w[metric],0)
  const max = Object.fromEntries(common.map(metric => [metric,Math.max(...all.map(row => row[metric] ?? 0), 1e-10)]))
  routes.forEach((route,i) => {
    route.coverage = coverage
    route.score = coverage ? common.reduce((sum,metric) => sum+w[metric]*(all[i][metric] ?? 0)/max[metric],0)/coverage : null
  })
  return common
}

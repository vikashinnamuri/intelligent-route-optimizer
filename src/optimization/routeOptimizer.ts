import type {Candidate, Plan, Result, Weights} from '../types'
import {visitStop} from './constraints'
import type {Matrix} from './matrix'
import {nearestNeighbor} from './nearestNeighbor'
import {comparableScores, priorityPenalty} from './scoring'
import {improve} from './twoOpt'
import {planTime} from '../utils/time'

export function edgeOrder(order:number[],returnToStart:boolean) {
  const path = [0,...order,...(returnToStart?[0]:[])]
  return path.slice(1).map((to,i) => [path[i],to] as const)
}
export function estimate(plan:Plan,matrix:Matrix,order:number[]) {
  const start = planTime(plan.departure, plan.timeZone)
  let time = start
  let distance = 0
  let missed = 0
  const timeline = []
  for (const [from,to] of edgeOrder(order,plan.returnToStart)) {
    const edge = matrix[from][to]
    if (!edge) return {seconds:Infinity,distance:Infinity,priority:Infinity,missed:Infinity}
    time += edge.seconds*1000
    distance += edge.meters
    if (!to) continue
    const visit = visitStop(plan.stops[to-1],time,plan.timeZone)
    timeline.push(visit)
    time = visit.departure
    if (visit.stop.hard && visit.late) missed++
  }
  return {seconds:(time-start)/1000,distance,priority:priorityPenalty(timeline,start),missed}
}
function permutations(prefix:number[],remaining:number[],visit:(order:number[])=>void) {
  if (!remaining.length) visit(prefix)
  remaining.forEach((value,index) => permutations([...prefix,value],remaining.filter((_,i) => i!==index),visit))
}
export function shortlist(plan:Plan,matrix:Matrix,limit = 5) {
  const original = plan.stops.map((_,i) => i+1)
  const fixed = plan.stops.findIndex(stop => stop.id===plan.fixedEnd)+1
  const free = original.filter(i => i!==fixed)
  const found = new Map<string,{order:number[]; seconds:number; distance:number; priority:number; missed:number}>()
  const visit = (order:number[]) => {
    const key = order.join(',')
    if (!found.has(key)) found.set(key,{order,...estimate(plan,matrix,order)})
    return found.get(key)!
  }
  const objectives = [
    (value: ReturnType<typeof visit>) => value.seconds,
    (value: ReturnType<typeof visit>) => value.distance/9+value.seconds*0.1,
    (value: ReturnType<typeof visit>) => value.seconds*0.65+value.distance/15+value.priority*15
  ]
  const seeds = objectives.map((_,i) => nearestNeighbor(plan,matrix,i))
  for (const index of free) seeds.push(nearestNeighbor(plan,matrix,1,index))
  for (const seed of seeds) for (const objective of objectives) improve(seed,free.length,order => {
    const value = visit(order)
    return value.missed*1e8+objective(value)
  },visit)
  if (free.length<=6) permutations([],free,order => visit(fixed?[...order,fixed]:order))
  const valid = [...found.values()].filter(value => Number.isFinite(value.seconds))
  const ranked = objectives.map(objective => [...valid].sort((a,b) => a.missed-b.missed || objective(a)-objective(b)))
  const result = new Map([[original.join(','),original]])
  for (let rank=0; rank<valid.length && result.size<limit; rank++) {
    for (const group of ranked) {
      const order = group[rank].order
      result.set(order.join(','),order)
      if (result.size>=limit) break
    }
  }
  return [...result.values()]
}
export function select(routes:Candidate[], weights:Weights) {
  const feasible = routes.filter(route => !route.error && !route.violations.length && route.closure !== 'blocked')
  const verified = feasible.filter(route => route.closure==='clear')
  const pool = verified.length ? verified : feasible
  const common = comparableScores(pool,weights)
  const original = routes[0] ?? null
  const fastest = [...pool].sort((a,b) => a.elapsed-b.elapsed)[0]
  const sameCurrency = pool.length > 0 && pool.every(route => route.toll && route.toll.currency===pool[0].toll?.currency)
  const cost = [...pool].sort((a,b) => {
    if (sameCurrency) return (a.toll!.amount-b.toll!.amount) || a.distance-b.distance
    return a.distance-b.distance
  })[0]
  const balanced = [...pool].sort((a,b) => (a.score ?? Infinity)-(b.score ?? Infinity) || a.elapsed-b.elapsed)[0]
  const results: Result[] = [
    {label:'Original route',route:original},
    {label:'Fastest route',route:fastest ?? null},
    {label:sameCurrency ? 'Lowest-cost route':'Distance-based route',route:cost ?? null},
    {label:'Balanced route',route:balanced ?? null}
  ]
  return {results,common,poolSize:pool.length}
}

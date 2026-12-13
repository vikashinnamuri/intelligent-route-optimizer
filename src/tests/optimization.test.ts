import {describe,expect,it} from 'vitest'
import {buildMatrix,type Matrix} from '../optimization/matrix'
import {incidentMatch,visitStop} from '../optimization/constraints'
import {estimate,select,shortlist} from '../optimization/routeOptimizer'
import {comparableScores,normalizeWeights} from '../optimization/scoring'
import {defaultWeights,defaultWeather,type Candidate,type Incident} from '../types'
import {demoLeg,demoPlan} from '../services/demo'
import {parseToll} from '../services/google'
import {weatherRisk,riskLabel} from '../services/openweather'

describe('directed route optimization',() => {
  it('preserves asymmetric distances and travel times',async () => {
    const matrix=await buildMatrix(3,async(from,to)=>({seconds:from*9+to,meters:from*50+to}),new AbortController().signal)
    expect(matrix[0][1]).toEqual({seconds:1,meters:1})
    expect(matrix[1][0]).toEqual({seconds:9,meters:50})
    expect(matrix[0][0]).toBeNull()
  })
  const routeMatrix: Matrix = [
    [null,{seconds:120,meters:1200},{seconds:105,meters:1000}],
    [{seconds:100,meters:1400},null,{seconds:120,meters:950}],
    [{seconds:80,meters:1200},{seconds:115,meters:1100},null]
  ]
  it('includes the original and considers earlier arrival at critical destinations', () => {
    const plan=demoPlan()
    plan.stops=plan.stops.slice(0,2)
    expect(shortlist(plan,routeMatrix)).toEqual([[1,2],[2,1]])
    expect(estimate(plan,routeMatrix,[2,1]).priority).toBeLessThan(estimate(plan,routeMatrix,[1,2]).priority)
  })
  it('enforces hard deadline feasibility and preserves the fixed final stop in optimized orders', () => {
    const plan=demoPlan()
    plan.stops=plan.stops.slice(0,2)
    plan.stops[1].deadline = new Date(Date.parse(plan.departure)+110000).toISOString()
    plan.stops[1].hard = true
    expect(estimate(plan,routeMatrix,[1,2]).missed).toBe(1)
    expect(estimate(plan,routeMatrix,[2,1]).missed).toBe(0)
    plan.fixedEnd=plan.stops[0].id
    expect(shortlist(plan,routeMatrix)).toEqual([[1,2],[2,1]])
    expect(visitStop(plan.stops[1],Date.parse(plan.departure)+120000).late).toBe(10000)
  })
  it('rejects geometric closure intersections only while the closure is relevant', () => {
    const now=Date.now()
    const leg=demoLeg([37.7,-122.4],[37.75,-122.45],now)
    const incident: Incident={id:'test',closure:true,type:'Road closure',path:[[37.69,-122.43],[37.71,-122.43]],start:new Date(now-60000).toISOString(),end:new Date(now+60000).toISOString()}
    expect(incidentMatch(leg,[incident],now,now+60000).blocked).toBe(true)
    expect(incidentMatch(leg,[incident],now+120000,now+180000).blocked).toBe(false)
    expect(incidentMatch(leg,[{...incident,path:[[37.82,-122.43]]}],now,now+60000).blocked).toBe(false)
  })
})
function candidate(patch:Partial<Candidate>={}) : Candidate {
  return {order:[1],legs:[],timeline:[],elapsed:100,driving:80,distance:800,delay:null,noTraffic:null,toll:null,weather:null,weatherComplete:false,priority:8,violations:[],closure:'clear',score:null,coverage:0,...patch}
}
describe('evidence-based ranking',() => {
  it('excludes missing tolls from the whole comparison, preserves unknown price and relabels cost result',()=>{
    const first=candidate({toll:{currency:'USD',amount:4}})
    const second=candidate({distance:900})
    expect(comparableScores([first,second],defaultWeights)).toEqual(['duration','distance','priority'])
    expect(first.coverage).toBeCloseTo(0.65)
    expect(second.toll).toBeNull()
    expect(select([first,second],defaultWeights).results[2].label).toBe('Distance-based route')
    expect(parseToll({routes:[{distanceMeters:200,travelAdvisory:{tollInfo:{}}}]},demoLeg([37,-122],[37.01,-122],Date.now()))).toBeNull()
  })
  it('keeps blocked and mandatory-late routes out of optimized results',()=>{
    const blocked=candidate({elapsed:10,closure:'blocked'})
    const late=candidate({elapsed:30,violations:['Mandatory deadline missed']})
    const unverified=candidate({elapsed:40,closure:'unverified'})
    const clear=candidate()
    const result=select([blocked,late,unverified,clear],defaultWeights)
    expect(result.results[0].route).toBe(blocked)
    expect(result.results.slice(1).every(item=>item.route===clear)).toBe(true)
  })
  it('accepts toll prices only for equivalent Google route geometry',()=>{
    const fixture = {
      distanceMeters:786000,
      polyline:{encodedPolyline:'_p~iF~ps|U_ulLnnqC_mqNvxq`@'},
      travelAdvisory:{tollInfo:{estimatedPrice:[{currencyCode:'USD',units:'5',nanos:250000000}]}}
    }
    const leg = {...demoLeg([38.5,-120.2],[43.252,-126.453],Date.now()),meters:786000}
    expect(parseToll({routes:[fixture]},leg)).toBeNull()
    leg.geometry=[[38.5,-120.2],[40.7,-120.95],[43.252,-126.453]]
    expect(parseToll({routes:[fixture]},leg)).toEqual({currency:'USD',amount:5.25})
  })
  it('uses normalized nonnegative weights and a safe all-zero fallback',()=>{
    expect(Object.values(normalizeWeights({...defaultWeights,distance:50})).reduce((a,b)=>a+b,0)).toBeCloseTo(1)
    expect(normalizeWeights({duration:0,traffic:0,distance:0,toll:0,weather:0,priority:0}).weather).toBeCloseTo(1/6)
  })
  it('grades severe weather and ignores missing fields in the numeric sample',()=>{
    expect(riskLabel(weatherRisk({rain:10,wind:12,visibility:9000,condition:'Rain'},defaultWeather))).toBe('Severe')
    expect(riskLabel(weatherRisk({rain:null,wind:4,visibility:null,condition:'Clear'},defaultWeather))).toBe('Low')
    expect(riskLabel(weatherRisk({rain:1,wind:4,visibility:9000,condition:'Thunderstorm'},defaultWeather))).toBe('Severe')
  })
})

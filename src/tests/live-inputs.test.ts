import {describe, expect, it} from 'vitest'
import {chennaiPlan} from '../services/chennai'
import {confirmAddress,distinctMatches,resolveAddress,unambiguousMatch} from '../services/geocoding'
import {ApiClient} from '../services/client'
import {visitStop} from '../optimization/constraints'
import {inspectPlan} from '../utils/validation'
import {defaultDeparture,planTime} from '../utils/time'
import {createStageTracker,stageTask,type StageLog} from '../services/stages'
import type {Place} from '../types'

const now=Date.parse('2026-08-15T18:25:00Z')
describe('Chennai local time and destination validation',()=>{
  it('starts ten minutes later across midnight in Chennai and provides empty optional dates',()=>{
    const plan=chennaiPlan(now)
    expect(plan.departure).toBe('2026-08-16T00:05')
    expect(defaultDeparture(plan.timeZone,now)).toBe(plan.departure)
    expect(planTime(plan.departure,plan.timeZone)).toBe(now+600000)
    expect(plan.stops.map(stop=>[stop.priority,stop.minutes,stop.ready,stop.deadline,stop.hard])).toEqual(Array.from({length:5},()=>['Medium',10,'','',false]))
    expect(inspectPlan(plan,'Live',false,now).issues).toEqual({})
  })
  it('reports individual problems without changing dates',()=>{
    const plan=chennaiPlan(now)
    plan.departure='2026-08-15T23:00'
    const [first,second,third]=plan.stops
    first.deadline='2026-08-15T22:50'
    second.ready='2026-08-16T04:00'
    second.deadline='2026-08-16T04:00'
    third.deadline='2026-02-31T04:00'
    const outcome=inspectPlan(plan,'Live',false,now)
    expect(outcome.issues.departure[0]).toMatch(/future/)
    expect(outcome.issues[first.id][0]).toMatch(/after departure/)
    expect(outcome.issues[second.id][0]).toMatch(/before the arrival deadline/)
    expect(outcome.issues[third.id][0]).toMatch(/valid arrival deadline/)
    expect(outcome.warnings[second.id]).toMatch(/long wait/)
    expect(first.deadline).toBe('2026-08-15T22:50')
  })
  it('uses the Chennai timezone in the routed stop calculations',()=>{
    const plan=chennaiPlan(now)
    const stop={...plan.stops[0],ready:'2026-08-16T00:30',deadline:'2026-08-16T00:40'}
    const visit=visitStop(stop,now+20*60000,plan.timeZone)
    expect(visit.wait).toBe(15*60000)
    expect(visit.late).toBe(0)
    expect(visit.departure).toBe(Date.parse('2026-08-15T19:10:00Z'))
  })
})
describe('location resolution and unavailable metrics',()=>{
  const first:Place={id:'a',name:'Adyar',address:'Adyar, Chennai, Tamil Nadu',point:[13,80]}
  const second:Place={id:'b',name:'Road',address:'Adyar Main Road, Chennai, Tamil Nadu',point:[13.1,80.1]}
  it('deduplicates identical coordinates and requires selection for ambiguous searches',()=>{
    const matches=distinctMatches([first,{...first,id:'duplicate'},second])
    expect(matches).toEqual([first,second])
    expect(unambiguousMatch('Adyar, Chennai, Tamil Nadu, India',matches,false)).toBeUndefined()
    expect(unambiguousMatch('Adyar, Chennai, Tamil Nadu, India',matches,true)).toBe(first)
    const plan=chennaiPlan(now)
    expect(confirmAddress(plan.stops[0],first)).toMatchObject({id:plan.stops[0].id,priority:'Medium',point:[13,80]})
  })
  it('distinguishes empty geocoding results from provider failures',async ()=>{
    const signal=new AbortController().signal
    const offline=new ApiClient(()=>{},async()=>Response.json({error:'forbidden'}, {status:403}))
    const empty=new ApiClient(()=>{},async()=>Response.json({results:[]}))
    await expect(resolveAddress(empty,'Live','test','Chennai road',signal)).resolves.toMatchObject({matches:[],error:expect.stringContaining('No matching')})
    await expect(resolveAddress(offline,'Live','test','Chennai road',signal)).resolves.toMatchObject({matches:[],error:expect.stringContaining('API permission unavailable (HTTP 403)')})
  })
  it('keeps partial evidence and labels missing stage results',async ()=>{
    let log:StageLog={}
    const start=createStageTracker(next=>{log=next})
    const signal=new AbortController().signal
    await stageTask(start,'weather',signal,async()=>null,'Forecast missing')
    expect(log.weather).toMatchObject({status:'Unavailable',error:'Forecast missing'})
    await stageTask(start,'weather',signal,async()=>({temperature:32}))
    expect(log.weather).toMatchObject({status:'Partial',complete:1,incomplete:1})
  })
})

import {describe, expect, it} from 'vitest'
import {chennaiPlan} from '../services/chennai'
import {confirmAddress,distinctMatches,resolveAddress,unambiguousMatch} from '../services/geocoding'
import {ApiClient} from '../services/client'
import {inspectPlan} from '../utils/validation'
import {createStageTracker,stageTask,type StageLog} from '../services/stages'
import type {Place} from '../types'

describe('Chennai locations',()=>{
  it('provides a starting location and five destinations for address resolution',()=>{
    const plan=chennaiPlan()
    expect(plan.timeZone).toBe('Asia/Kolkata')
    expect(plan.start.name).toBe('Mogappair West')
    expect(plan.stops).toHaveLength(5)
    expect(inspectPlan(plan,false)).toEqual({})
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
    const plan=chennaiPlan()
    expect(confirmAddress(plan.stops[0],first)).toMatchObject({id:plan.stops[0].id,point:[13,80]})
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

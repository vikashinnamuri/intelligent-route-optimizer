import {useEffect,useMemo,useRef,useState} from 'react'
import type {Candidate, Mode, Place, Plan, Provider, Weights, WeatherRules} from '../types'
import {defaultWeather,defaultWeights} from '../types'
import {select} from '../optimization/routeOptimizer'
import {ApiClient,ApiError,type Connection} from '../services/client'
import {demoPlan,emptyPlan} from '../services/demo'
import {emptyKeys,optimize,testConnection,type Keys} from '../services/optimize'
import {chennaiPlan} from '../services/chennai'
import {confirmAddress,unambiguousMatch} from '../services/geocoding'
import {createStageTracker,stages,type StageLog,type StartStage} from '../services/stages'
import {inspectPlan,validAddress,validPoint} from '../utils/validation'
import {useAddressSearch} from './useAddressSearch'

const freshConnections = ():Record<Provider,Connection|string> => ({'TomTom':'Not configured','Google Routes':'Not configured','OpenWeather':'Not configured'})
export function useWorkspace() {
  const [mode,setMode] = useState<Mode>('Demo')
  const [plan,setPlan] = useState<Plan>(demoPlan)
  const [keys,setKeys] = useState<Keys>(emptyKeys)
  const [connections,setConnections] = useState(freshConnections)
  const [weights,setWeights] = useState<Weights>(defaultWeights)
  const [rules,setRules] = useState<WeatherRules>(defaultWeather)
  const [limit,setLimit] = useState(4)
  const [routes,setRoutes] = useState<Candidate[]>([])
  const [runPlan,setRunPlan] = useState<Plan|null>(null)
  const [progress,setProgress] = useState('')
  const [stageLog,setStageLog] = useState<StageLog>({})
  const [issues,setIssues] = useState<Record<string,string[]>>({})
  const [notice,setNotice] = useState('')
  const [budget,setBudget] = useState(160)
  const [revision,setRevision] = useState(0)
  const [testing,setTesting] = useState<Provider|null>(null)
  const controller = useRef<AbortController|null>(null)
  const resume = useRef(false)
  const [client] = useState(() => new ApiClient(() => setRevision(value => value+1)))
  const selection = useMemo(() => select(routes,weights),[routes,weights])
  const address = useAddressSearch(client,mode,keys.TomTom)
  const cancel = () => {
    controller.current?.abort()
    address.reset()
    resume.current=false
  }
  useEffect(() => () => controller.current?.abort(),[])
  function clearResults() {
    setRoutes([])
    setRunPlan(null)
    setNotice('')
  }
  function changeMode(next:Mode) {
    if (next===mode || controller.current) return
    address.reset()
    resume.current=false
    setMode(next)
    setPlan(next==='Demo'?demoPlan():emptyPlan())
    setIssues({})
    setStageLog({})
    clearResults()
  }
  function updatePlan(next:Plan, resolvedId?:string) {
    const places = [next.start,...next.stops]
    for (const previous of [plan.start,...plan.stops]) {
      const current = places.find(place => place.id===previous.id)
      if (!current || current.address!==previous.address || (!validPoint(previous.point) && validPoint(current.point))) {
        address.invalidate(previous.id)
      }
    }
    if (!resolvedId) resume.current=false
    setPlan(next)
    setIssues(current => {
      const remaining = inspectPlan(next,mode).issues
      return Object.fromEntries(Object.keys(current).filter(id => remaining[id]).map(id => [id,remaining[id]]))
    })
    clearResults()
  }
  function setKey(provider:Provider,value:string) {
    client.clearCache()
    if (provider==='TomTom') address.reset()
    setKeys(current => ({...current,[provider]:value.trim()}))
    setConnections(current => ({...current,[provider]:value.trim()?'Not tested':'Not configured'}))
    if (mode==='Live') clearResults()
  }
  function begin() {
    const aborter = new AbortController()
    controller.current = aborter
    clearResults()
    setStageLog({})
    const start = createStageTracker((log,stage) => {
      setStageLog(log)
      if (stage) setProgress(stages[stage][0]+'…')
    })
    return {aborter,start}
  }
  function finish() {
    controller.current=null
    setProgress('')
  }
  async function resolvePlan(input:Plan, useMode:Mode, signal:AbortSignal, start:StartStage) {
    const unresolved = [input.start,...input.stops].filter(place => validAddress(place.address) && !validPoint(place.point))
    const errors: Record<string,string[]> = {}
    const end = start('addresses')
    if (!unresolved.length) {
      end('Skipped','No unresolved addresses to search.')
      return {resolved:input,errors}
    }
    if (useMode==='Live' && !keys.TomTom) {
      const message = 'Add a TomTom key in API Settings or enter coordinates manually.'
      end('Unavailable',message)
      return {resolved:input,errors:Object.fromEntries(unresolved.map(place => [place.id,[message]]))}
    }
    const picks = new Map<string,Place>()
    await Promise.all(unresolved.map(async place => {
      const result = await address.search(place, !!address.lookups[place.id]?.error,useMode)
      const pick = unambiguousMatch(place.address,result.matches,input.timeZone==='Asia/Kolkata')
      if (pick) picks.set(place.id,pick)
      else errors[place.id] = [result.error ?? 'Multiple matches found. Select the correct address below.']
    }))
    if (signal.aborted) {
      end('Cancelled','Cancelled by user.')
      signal.throwIfAborted()
    }
    const resolved = {
      ...input,
      start:picks.has(input.start.id)?confirmAddress(input.start,picks.get(input.start.id)!):input.start,
      stops:input.stops.map(stop => picks.has(stop.id)?confirmAddress(stop,picks.get(stop.id)!):stop)
    }
    const details = [...new Set(Object.values(errors).flat())]
    const needsChoice = unresolved.some(place => errors[place.id]?.[0].startsWith('Multiple matches'))
    end(details.length ? (needsChoice ? 'Needs confirmation' : 'Failed') : 'Complete',details.join(' ') || undefined)
    setPlan(resolved)
    return {resolved,errors}
  }
  async function run() {
    if (controller.current || testing) return
    resume.current=false
    const {aborter,start} = begin()
    try {
      const validate = start('inputs')
      const basic = inspectPlan(plan,mode,false).issues
      validate(Object.keys(basic).length ? 'Failed' : 'Complete',Object.values(basic).flat()[0])
      const {resolved,errors} = await resolvePlan(plan,mode,aborter.signal,start)
      const found = {...inspectPlan(resolved,mode).issues}
      for (const [id,messages] of Object.entries(errors)) {
        found[id] = [...messages,...(basic[id] ?? [])]
      }
      setIssues(found)
      if (Object.keys(found).length) {
        resume.current = !Object.keys(basic).length && Object.values(errors).some(messages => messages[0].startsWith('Multiple matches'))
        setNotice(found.departure?.[0] ?? found.plan?.[0] ?? 'Review the highlighted locations and correct their inputs.')
        return
      }
      if (mode==='Live' && !keys.TomTom) {
        const unavailable = start('matrix')
        unavailable('Unavailable','TomTom Routing requires an API key.')
        setNotice('Add a TomTom key in API Settings before optimizing in Live mode.')
        return
      }
      const results=await optimize(resolved,mode,client,keys,rules,limit,aborter.signal,setProgress,start)
      setRoutes(results)
      setRunPlan(resolved)
      if (mode==='Live' && client.used>=client.budget) setNotice('Session request budget reached. Comparison uses the candidates evaluated so far.')
      else if (results.every(route => route.error || route.violations.length || route.closure==='blocked')) {
        setNotice(results.every(route => route.error) ? (results[0]?.error ?? 'No complete route returned by TomTom.') : 'No route met all hard constraints. See the route comparison for details.')
      }
    } catch (error) {
      setNotice(aborter.signal.aborted?'Optimization cancelled.':error instanceof ApiError ? error.message : error instanceof Error ? error.message : 'Optimization failed.')
    } finally {finish()}
  }
  useEffect(() => {
    if (resume.current && !progress && [plan.start,...plan.stops].every(place => validPoint(place.point))) void run()
  })
  async function loadChennai() {
    if (controller.current || testing) return
    address.reset()
    resume.current=false
    setMode('Live')
    setIssues({})
    const input = chennaiPlan()
    setPlan(input)
    const {aborter,start} = begin()
    try {
      const {errors} = await resolvePlan(input,'Live',aborter.signal,start)
      setIssues(errors)
      if (Object.keys(errors).length) setNotice(keys.TomTom ? 'Confirm the matching Chennai addresses in the highlighted cards.' : 'Add a TomTom key in API Settings to resolve the Chennai addresses.')
    } catch {
      if (aborter.signal.aborted) setNotice('Address resolution cancelled.')
    } finally {finish()}
  }
  async function test(provider:Provider) {
    if (testing || progress) return
    setTesting(provider)
    const aborter=new AbortController()
    try {
      client.clearCache()
      await testConnection(client,keys,provider,aborter.signal)
      setConnections(current => ({...current,[provider]:'Connected'}))
    } catch (error) {
      setConnections(current => ({...current,[provider]:error instanceof ApiError && error.status!=='Request rejected' ? error.status:'API permission unavailable'}))
    } finally {setTesting(null)}
  }
  function changeBudget(value:number) {
    const next = Number.isFinite(value) ? Math.max(1,Math.min(500,Math.floor(value))) : 160
    client.budget=next
    setBudget(next)
  }
  return {mode,plan,updatePlan,changeMode,keys,setKey,connections,client,weights,setWeights,rules,setRules,limit,setLimit,progress,notice,run,cancel,test,testing,selection,runPlan,budget,changeBudget,revision,
    issues,warnings:inspectPlan(plan,mode,false).warnings,address,loadChennai,stageLog}
}
export type Workspace = ReturnType<typeof useWorkspace>

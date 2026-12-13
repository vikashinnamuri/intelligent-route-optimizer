import {useEffect,useMemo,useRef,useState} from 'react'
import type {Candidate, Mode, Plan, Provider, Weights, WeatherRules} from '../types'
import {defaultWeather,defaultWeights} from '../types'
import {select} from '../optimization/routeOptimizer'
import {ApiClient,ApiError,type Connection} from '../services/client'
import {demoPlan,emptyPlan} from '../services/demo'
import {emptyKeys,optimize,testConnection,type Keys} from '../services/optimize'
import {validatePlan} from '../utils/validation'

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
  const [notice,setNotice] = useState('')
  const [budget,setBudget] = useState(160)
  const [revision,setRevision] = useState(0)
  const [testing,setTesting] = useState<Provider|null>(null)
  const controller = useRef<AbortController|null>(null)
  const client = useMemo(() => new ApiClient(() => setRevision(value => value+1)),[])
  const selection = useMemo(() => select(routes,weights),[routes,weights])
  const cancel = () => controller.current?.abort()
  useEffect(() => () => controller.current?.abort(),[])
  function changeMode(next:Mode) {
    if (next===mode || controller.current) return
    setMode(next)
    setPlan(next==='Demo'?demoPlan():emptyPlan())
    setRoutes([])
    setRunPlan(null)
    setNotice('')
  }
  function updatePlan(next:Plan) {
    setPlan(next)
    setRoutes([])
    setRunPlan(null)
    setNotice('')
  }
  function setKey(provider:Provider,value:string) {
    client.clearCache()
    setKeys(current => ({...current,[provider]:value.trim()}))
    setConnections(current => ({...current,[provider]:value.trim()?'Not tested':'Not configured'}))
    if (mode==='Live') {setRoutes([]);setRunPlan(null)}
  }
  async function run() {
    if (controller.current) return
    const invalid = validatePlan(plan)
    if (invalid) {setNotice(invalid);return}
    if (mode==='Live' && !keys.TomTom) {setNotice('Add a TomTom key in API Settings before optimizing in Live mode.');return}
    const aborter = new AbortController()
    controller.current = aborter
    setNotice('')
    setRoutes([])
    setRunPlan(null)
    try {
      const results=await optimize(plan,mode,client,keys,rules,limit,aborter.signal,setProgress)
      setRoutes(results)
      setRunPlan(plan)
      if (mode==='Live' && client.used>=client.budget) setNotice('Session request budget reached. Comparison uses the candidates evaluated so far.')
    } catch (error) {
      setNotice(aborter.signal.aborted?'Optimization cancelled.':error instanceof Error ? error.message:'Optimization failed.')
    } finally {
      controller.current=null
      setProgress('')
    }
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
  return {mode,plan,updatePlan,changeMode,keys,setKey,connections,client,weights,setWeights,rules,setRules,limit,setLimit,progress,notice,run,cancel,test,testing,selection,runPlan,budget,changeBudget,revision}
}
export type Workspace = ReturnType<typeof useWorkspace>

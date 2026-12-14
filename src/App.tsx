import {useEffect,useState} from 'react'
import {ArrowUpRight,ClipboardCheck,LayoutDashboard,Route,Settings2,Zap} from 'lucide-react'
import {useWorkspace} from './hooks/useWorkspace'
import {providers} from './services/optimize'
import {demoPlan} from './services/demo'
import {RouteForm} from './components/RouteForm'
import {RouteMap} from './components/RouteMap'
import {Comparison,MetricCards,Timeline} from './components/Results'
import {Settings} from './pages/Settings'
import {Feasibility,ProcessingStages} from './pages/Feasibility'

const tabs = [{id:'dashboard',label:'Dashboard',Icon:LayoutDashboard},{id:'feasibility',label:'Feasibility',Icon:ClipboardCheck},{id:'settings',label:'API Settings',Icon:Settings2}] as const
const currentPage = () => tabs.find(tab=>tab.id===location.hash.slice(1))?.id ?? 'dashboard'
export default function App() {
  const workspace=useWorkspace()
  const {mode,plan,progress,notice,connections,selection,client,testing} = workspace
  const [page,setPage]=useState(currentPage)
  const [active,setActive]=useState(3)
  useEffect(()=>{
    const update=()=>setPage(currentPage())
    window.addEventListener('hashchange',update)
    return ()=>window.removeEventListener('hashchange',update)
  },[])
  const displayed=workspace.runPlan
  const selectedIndex=displayed && !selection.results[active]?.route && selection.results[0]?.route ? 0 : active
  const activeRoute=selection.results[selectedIndex]?.route
  const usable=displayed && activeRoute && !activeRoute.error ? activeRoute : null
  return <>
    <header className="topbar"><div className="shell topbar-inner">
      <a className="brand" href="#dashboard"><span className="brand-icon"><Route size={22}/></span><span>Intelligent Route Optimizer</span></a>
      <nav aria-label="Main navigation">{tabs.map(({id,label,Icon})=><a key={id} className={page===id?'nav-active':''} aria-current={page===id?'page':undefined} href={'#'+id}><Icon size={16}/>{label}</a>)}</nav>
    </div></header>
    <main className="shell">
      <div className="intro"><div><h1>{page==='dashboard'?'Route workspace':page==='settings'?'API settings & preferences':'Feasibility & diagnostics'}</h1>
        <p>{page==='dashboard'?'Plan stops, evaluate road conditions, and compare route alternatives.':page==='settings'?'Configure provider credentials, session limits, and scoring.':'Inspect data coverage and browser API requests.'}</p></div>
        <div className="segmented" aria-label="Operating mode">{(['Demo','Live'] as const).map(item=><button key={item} type="button" aria-pressed={mode===item} disabled={!!progress||!!testing} className={mode===item?'current':''} onClick={()=>{workspace.changeMode(item);setActive(3)}}>{item} mode</button>)}</div>
      </div>
      <div className="mode-strip"><span className={'mode-dot '+(mode==='Live'?'live':'')}/>{mode==='Demo'?'Demo mode uses simulated routes and weather.':'Live mode uses browser requests to the API providers.'}{mode==='Demo'&&page==='dashboard'&&<button disabled={!!progress} className="text-button" type="button" onClick={()=>workspace.updatePlan(demoPlan())}>Reload example <ArrowUpRight size={13}/></button>}</div>
      {page==='settings'&&<Settings workspace={workspace}/>}
      {page==='feasibility'&&<Feasibility workspace={workspace} active={selectedIndex}/>}
      {page==='dashboard'&&<>
        <div className="overview">
          <article><small>Destinations</small><strong>{plan.stops.length}<span> / 10</span></strong></article>
          <article><small>Optimization status</small><strong className="overview-status">{progress?'Running':displayed?(selection.poolSize?'Completed':'No eligible route'):'Ready'}</strong></article>
          <article><small>Requests attempted</small><strong>{client.used}<span> / {workspace.budget}</span></strong><div className="usage-detail">
            <span>{client.totalUsage.successful} successful</span><span>{client.totalUsage.failed} failed</span>
            <span>{client.totalUsage.matrixElements} matrix elements</span><span>{client.totalUsage.cacheHits} cache hits</span>
            <span>{client.totalUsage.rateLimited} rate-limited</span><a href="#settings">Usage by provider</a>
          </div></article>
          <article><small>API connections</small><div className="connections">{providers.map(provider=><a key={provider} href="#settings"><span className={'status-dot '+(connections[provider]==='Connected'?'live':'')}/>{provider}<span className="connection-state">{connections[provider]}</span></a>)}</div></article>
        </div>
        <div className="work-grid"><RouteForm workspace={workspace}/><div className="stack">
          <RouteMap plan={displayed??plan} results={displayed?selection.results:[]} active={selectedIndex} setActive={setActive} mode={mode}/>
          <div className="panel run-panel"><div><strong aria-live="polite">{progress || 'Find the best eligible route'}</strong><p aria-live="polite">{notice || (progress?'You can cancel the remaining requests.':'Compare duration, distance, closures, weather, and stop priorities.')}</p></div>
            {progress?<button type="button" className="button secondary" onClick={workspace.cancel}>Cancel</button>:<button type="button" className="button primary" disabled={!!testing} onClick={()=>{setActive(3);void workspace.run()}}><Zap size={17}/> Optimize route</button>}</div>
          {displayed && !usable && <div className="mode-strip">Select an evaluated route in the comparison to inspect its details.</div>}
          <MetricCards route={usable}/>
          {displayed&&<Comparison {...selection} active={selectedIndex} setActive={setActive}/>}
          {usable&&<Timeline route={usable} zone={displayed?.timeZone}/>}
          {!!Object.keys(workspace.stageLog).length&&<ProcessingStages log={workspace.stageLog} demo={mode==='Demo'}/>}
        </div></div>
      </>}
      <footer>Intelligent Route Optimizer <span>Browser-based feasibility prototype</span></footer>
    </main>
  </>
}

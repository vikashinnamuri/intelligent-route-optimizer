import {KeyRound,SlidersHorizontal} from 'lucide-react'
import {metrics} from '../types'
import type {Provider} from '../types'
import type {Workspace} from '../hooks/useWorkspace'
import {normalizeWeights} from '../optimization/scoring'
import {providers} from '../services/credentials'
import {metricNames} from '../components/Results'

const keyNames:Record<Provider,string> = {'TomTom':'TOMTOM_API_KEY','Google Routes':'GOOGLE_MAPS_API_KEY','OpenWeather':'OPENWEATHER_API_KEY'}
const usageFields = [
  ['attempted','Requests attempted'],['successful','Successful requests'],['failed','Failed requests'],
  ['matrixElements','Matrix elements consumed'],['cacheHits','Cache hits'],['rateLimited','Rate-limited requests']
] as const
export function Settings({workspace}: {workspace:Workspace}) {
  const {connections,keys,testing,progress,weights,rules,client} = workspace
  const normalized=normalizeWeights(weights)
  return <div className="settings-grid">
    <section className="panel"><div className="panel-heading"><div><h2>API settings</h2><p>Configure provider keys and test their connections.</p></div><KeyRound size={21}/></div>
      <div className="panel-content stack"><p className="muted">Connection tests call the real APIs from this browser and count toward your session limit. Restrict keys at the provider and check billing and free allowances before running live optimization.</p>
        <div>
          <label className="check"><input type="checkbox" checked={workspace.rememberKeys} disabled={!!progress || !!testing}
            onChange={event=>workspace.setRememberKeys(event.target.checked)}/> Remember API keys on this device</label>
          <p className="small muted">Use this on a device you trust. Clearing browser data removes saved keys.</p>
          {workspace.storageError && <p className="small danger" role="status">{workspace.storageError}</p>}
        </div>
        {providers.map(provider => <div className="provider" key={provider}>
          <div className="section-line"><strong>{provider}</strong><span className={'chip '+(connections[provider]==='Connected'?'selected':'')}>{testing===provider?'Testing…':connections[provider]}</span></div>
          <label className="field">{keyNames[provider]}<input type="password" autoComplete="off" spellCheck={false} autoCapitalize="off" value={keys[provider]} disabled={!!testing || !!progress} onChange={event=>workspace.setKey(provider,event.target.value)}/></label>
          <button className="button secondary" type="button" disabled={!keys[provider] || !!testing || !!progress} onClick={()=>void workspace.test(provider)}>Test connection</button>
          {workspace.connectionErrors[provider] && <p className="small danger" role="status">{workspace.connectionErrors[provider]}</p>}
          <dl className="usage-counters">{usageFields.map(([field,label])=><div key={field}><dt>{label}</dt><dd>{client.usage[provider][field]}</dd></div>)}</dl>
          {client.paused(provider) && <p className="small danger">Requests paused by provider quota{Number.isFinite(client.paused(provider))?' until '+new Date(client.paused(provider)!).toLocaleTimeString():'. Check usage with the provider.'}</p>}
        </div>)}
        <label className="field">Session request limit (1–500)<input type="number" min="1" max="500" value={workspace.budget} disabled={!!progress || !!testing} onChange={event=>workspace.changeBudget(event.target.valueAsNumber)}/></label>
        <p className="muted small">{workspace.client.used} attempts used · {Math.max(0,workspace.budget-workspace.client.used)} remaining. One session ends on reload. Retries count toward the limit.</p>
        <label className="field">Maximum concurrent requests<select value={client.maxConcurrency} disabled={!!progress || !!testing} onChange={event=>client.configure(Number(event.target.value),client.requestsPerSecond)}>
          {[1,2,3,4].map(value=><option key={value}>{value}</option>)}
        </select></label>
        <label className="field">Maximum requests per second<select value={client.requestsPerSecond} disabled={!!progress || !!testing} onChange={event=>client.configure(client.maxConcurrency,Number(event.target.value))}>
          {[0.25,0.5,1].map(value=><option key={value}>{value}</option>)}
        </select></label>
        <p className="small muted">The browser spaces every attempt, including retries. Matrix elements reflect cells returned by TomTom, including diagonal cells. Provider billing can differ.</p>
      </div>
    </section>
    <section className="panel"><div className="panel-heading"><div><h2>Optimization preferences</h2><p>Weights normalize automatically to 100%.</p></div><SlidersHorizontal size={21}/></div>
      <div className="panel-content stack">
        {metrics.map(metric=><label key={metric} className="range-label"><span>{metricNames[metric]} <strong>{(normalized[metric]*100).toFixed(1)}%</strong></span><input type="range" aria-label={metricNames[metric]} min="0" max="100" step="0.25" value={weights[metric]} onChange={event=>workspace.setWeights({...weights,[metric]:event.target.valueAsNumber})}/></label>)}
        <label className="field">Maximum sequences for detailed evaluation<select disabled={!!progress} value={workspace.limit} onChange={event=>workspace.setLimit(Number(event.target.value))}>{[3,4,5,6].map(value=><option key={value}>{value}</option>)}</select></label>
        <h3>Weather risk thresholds</h3>
        {([{key:'rain',label:'Rain (mm/h)'},{key:'wind',label:'Wind (m/s)'},{key:'visibility',label:'Low visibility reference (m)'}] as const).map(({key,label})=><label className="field" key={key}>{label}<input type="number" min="0.1" step="0.1" value={rules[key]} disabled={!!progress} onChange={event=>{const value=event.target.valueAsNumber;if (Number.isFinite(value) && value>0) workspace.setRules({...rules,[key]:value})}}/></label>)}
        <p className="small muted">Run optimization again to apply weather thresholds and the shortlist size.</p>
      </div>
    </section>
  </div>
}

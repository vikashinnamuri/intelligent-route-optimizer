import {useEffect,useRef,useState} from 'react'
import {ArrowDown,ArrowUp,LocateFixed,MapPin,Plus,Search,Trash2} from 'lucide-react'
import type {Place, Plan, Priority, Stop, Vehicle} from '../types'
import type {Workspace} from '../hooks/useWorkspace'
import {demoMatches,newStop} from '../services/demo'
import {geocode} from '../services/tomtom'
import {ApiError} from '../services/client'
import {validAddress,validPoint} from '../utils/validation'

function Address({place,onChange,workspace}: {place:Place;onChange:(place:Place)=>void;workspace:Workspace}) {
  const [matches,setMatches] = useState<Place[]>([])
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const request = useRef<AbortController|null>(null)
  useEffect(() => () => request.current?.abort(),[])
  async function search() {
    if (!validAddress(place.address)) {setMessage('Enter a complete address.');return}
    if (busy) return
    const controller=new AbortController()
    request.current=controller
    setBusy(true)
    setMatches([])
    setMessage('')
    try {
      const results = workspace.mode==='Demo' ? demoMatches(place.address) : await geocode(workspace.client,workspace.keys.TomTom,place.address,controller.signal)
      if (controller.signal.aborted) return
      setMatches(results)
      if (!results.length) setMessage(workspace.mode==='Demo'?'No fixture matches. Load the demo route or enter coordinates.':'No matching locations. Check the complete address.')
    } catch (error) {if (!controller.signal.aborted) setMessage(error instanceof ApiError?error.status:'Address search failed.')}
    finally {if (request.current===controller) {request.current=null;setBusy(false)}}
  }
  function editAddress(address:string) {
    request.current?.abort()
    setMatches([])
    setMessage('')
    onChange({...place,address,point:undefined})
  }
  return <>
    <label className="field">Address
      <span className="input-action">
        <input value={place.address} placeholder="Street address, city, country" onChange={event => editAddress(event.target.value)}/>
        <button type="button" className="icon-button" title="Find address" aria-label={'Find address for '+(place.name||'location')} disabled={busy} onClick={() => void search()}><Search size={17}/></button>
      </span>
    </label>
    {message && <p className="muted small" role="status">{message}</p>}
    {matches.length>0 && <ul className="matches">{matches.map((match,index) => <li key={match.id+index}><button type="button" onClick={() => {onChange({...place,address:match.address,point:match.point});setMatches([])}}>{match.address} · {match.point!.map(value => value.toFixed(5)).join(', ')}</button></li>)}</ul>}
    <details className="coordinates"><summary>{validPoint(place.point) ? 'Coordinates set' : 'Enter coordinates manually'}</summary>
      <div className="field-grid">
        {(['Latitude','Longitude'] as const).map((label,index) => <label key={label} className="field">{label}<input type="number" step="any" inputMode="decimal" value={Number.isFinite(place.point?.[index]) ? place.point![index] : ''} onChange={event => {
          const point: [number,number] = place.point ? [...place.point] : [NaN,NaN]
          point[index]=event.target.value===''?NaN:Number(event.target.value)
          onChange({...place,point})
        }}/></label>)}
      </div>
    </details>
  </>
}
export function RouteForm({workspace}: {workspace:Workspace}) {
  const {plan,updatePlan,mode,progress} = workspace
  const set = (patch:Partial<Plan>) => updatePlan({...plan,...patch})
  const change = (id:string,patch:Partial<Stop>) => set({stops:plan.stops.map(stop => stop.id===id?{...stop,...patch}:stop)})
  function move(index:number,direction:number) {
    const stops=[...plan.stops]
    const [stop]=stops.splice(index,1)
    stops.splice(index+direction,0,stop)
    set({stops})
  }
  return <section className="panel route-config">
    <div className="panel-heading"><div><h2>Route configuration</h2><p>Set your departure and confirm each stop.</p></div><MapPin size={21}/></div>
    <fieldset disabled={!!progress}>
      <div className="start-card"><div className="stop-title"><span className="stop-icon start"><LocateFixed size={16}/></span><strong>Starting location</strong></div>
        <Address key={mode} place={plan.start} onChange={start => set({start})} workspace={workspace}/>
      </div>
      <div className="section-line"><h3>Destinations</h3><span className="muted small">{plan.stops.length} / 10</span></div>
      <div className="stop-list">{plan.stops.map((stop,index) => <details className="stop-card" key={stop.id} open={!stop.name || !validPoint(stop.point) || undefined}>
        <summary><span className="stop-icon">{index+1}</span><span className="stop-label"><strong>{stop.name || 'Destination '+(index+1)}</strong><small>{stop.address || 'Enter an address'}</small></span><span className={'priority '+stop.priority.toLowerCase()}>{stop.priority}</span></summary>
        <div className="stop-fields">
          <label className="field">Destination name<input value={stop.name} onChange={event => change(stop.id,{name:event.target.value})}/></label>
          <Address place={stop} onChange={place => change(stop.id,place)} workspace={workspace}/>
          <div className="field-grid">
            <label className="field">Priority<select value={stop.priority} onChange={event => change(stop.id,{priority:event.target.value as Priority})}>{['Critical','High','Medium','Low'].map(priority => <option key={priority}>{priority}</option>)}</select></label>
            <label className="field">Service (min)<input type="number" min="0" max="1440" value={stop.minutes} onChange={event => change(stop.id,{minutes:Number(event.target.value)})}/></label>
          </div>
          <label className="field">Earliest service time<input type="datetime-local" value={stop.ready} onChange={event => change(stop.id,{ready:event.target.value})}/></label>
          <label className="field">Arrival deadline<input type="datetime-local" value={stop.deadline} onChange={event => change(stop.id,{deadline:event.target.value,hard:!!event.target.value && stop.hard})}/></label>
          <label className="check"><input type="checkbox" checked={stop.hard} disabled={!stop.deadline} onChange={event => change(stop.id,{hard:event.target.checked})}/> Mandatory deadline</label>
          <div className="stop-actions">
            <button type="button" className="icon-button" aria-label={'Move stop '+(index+1)+' up'} disabled={!index} onClick={()=>move(index,-1)}><ArrowUp size={16}/></button>
            <button type="button" className="icon-button" aria-label={'Move stop '+(index+1)+' down'} disabled={index===plan.stops.length-1} onClick={()=>move(index,1)}><ArrowDown size={16}/></button>
            <button type="button" className="icon-button danger" aria-label={'Delete stop '+(index+1)} onClick={()=>set({stops:plan.stops.filter(item => item.id!==stop.id),fixedEnd:plan.fixedEnd===stop.id?'':plan.fixedEnd})}><Trash2 size={16}/></button>
          </div>
        </div>
      </details>)}</div>
      <button className="button dashed" type="button" disabled={plan.stops.length>=10} onClick={()=>set({stops:[...plan.stops,newStop()]})}><Plus size={17}/> Add destination</button>
      <div className="plan-options">
        <label className="field">Departure date and time<input type="datetime-local" value={plan.departure} onChange={event => set({departure:event.target.value})}/></label>
        <label className="field">Vehicle<select value={plan.vehicle} onChange={event => set({vehicle:event.target.value as Vehicle})}><option value="car">Car</option><option value="truck">Truck</option><option value="motorcycle">Motorcycle</option></select></label>
        <label className="field">Fixed final destination<select value={plan.fixedEnd} disabled={plan.returnToStart} onChange={event => set({fixedEnd:event.target.value})}><option value="">Any destination</option>{plan.stops.map((stop,index) => <option key={stop.id} value={stop.id}>{stop.name||'Destination '+(index+1)}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={plan.returnToStart} onChange={event => set({returnToStart:event.target.checked,fixedEnd:''})}/> Return to starting location</label>
        <label className="check"><input type="checkbox" checked={plan.avoidTolls} onChange={event => set({avoidTolls:event.target.checked})}/> Avoid toll roads</label>
      </div>
    </fieldset>
  </section>
}

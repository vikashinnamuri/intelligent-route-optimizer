import {ApiError} from './client'

export const stages = {
  inputs: ['Validating inputs', 'Browser'],
  addresses: ['Resolving addresses', 'TomTom Geocoding'],
  matrix: ['Fetching travel matrix', 'TomTom Routing'],
  traffic: ['Retrieving traffic information', 'TomTom Routing'],
  closures: ['Checking road closures', 'TomTom Traffic Incidents'],
  tolls: ['Retrieving toll information', 'Google Routes and TomTom'],
  weather: ['Retrieving weather information', 'OpenWeather'],
  sequence: ['Optimizing destination sequence', 'Browser worker'],
  final: ['Generating final route', 'Browser']
} as const
export type Stage = keyof typeof stages
type Outcome = 'Complete' | 'Partial' | 'Unavailable' | 'Failed' | 'Needs confirmation' | 'Skipped' | 'Cancelled'
export type StageEntry = {
  status: Outcome | 'Running'; ms: number; active: number; complete: number; incomplete: number; error?: string
}
export type StageLog = Partial<Record<Stage, StageEntry>>
export type StartStage = (stage: Stage) => (outcome?: Outcome, detail?: string) => void

export function createStageTracker(publish: (log: StageLog, stage?: Stage) => void): StartStage {
  const log: StageLog = {}
  const publishState = () => {
    const entries = Object.keys(log) as Stage[]
    publish({...log}, entries.reverse().find(stage => log[stage]?.active))
  }
  return stage => {
    const start = performance.now()
    const prior = log[stage] ?? {status: 'Running', ms: 0, active: 0, complete: 0, incomplete: 0}
    log[stage] = {...prior, active: prior.active + 1, status: 'Running'}
    publishState()
    return (outcome = 'Complete', error) => {
      const current = log[stage]!
      const active = current.active - 1
      const complete = current.complete + Number(outcome === 'Complete')
      const incomplete = current.incomplete + Number(outcome !== 'Complete')
      log[stage] = {
        status: active ? 'Running' : incomplete && complete ? 'Partial' : outcome,
        active, complete, incomplete, ms: current.ms + Math.round(performance.now() - start), error: error ?? current.error
      }
      publishState()
    }
  }
}

export async function stageTask<T>(start: StartStage, stage: Stage, signal: AbortSignal, action: () => Promise<T>, missing?: string, isMissing: (value: T) => boolean = value => value == null) {
  const finish = start(stage)
  try {
    const value = await action()
    if (missing && isMissing(value)) finish('Unavailable', missing)
    else finish()
    return value
  } catch (error) {
    // API errors expose only a status category. General errors may contain request URLs.
    const detail = error instanceof ApiError ? error.status + (error.code ? ' (HTTP '+error.code+')' : '') : 'Stage could not complete.'
    finish(signal.aborted ? 'Cancelled' : 'Failed', signal.aborted ? 'Cancelled by user.' : detail)
    throw error
  }
}

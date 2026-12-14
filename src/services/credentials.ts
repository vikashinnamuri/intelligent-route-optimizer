import type {Provider} from '../types'

export type Keys = Record<Provider,string>
export const providers: Provider[] = ['TomTom','Google Routes','OpenWeather']
const storageKey = 'intelligent-route-optimizer.api-keys'
const sampleDefaults: Keys = {
  'TomTom': import.meta.env.VITE_TOMTOM_API_KEY?.trim() ?? '',
  'Google Routes': import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() ?? '',
  'OpenWeather': import.meta.env.VITE_OPENWEATHER_API_KEY?.trim() ?? ''
}

export function loadCredentials() {
  const keys = {...sampleDefaults}
  try {
    const value = localStorage.getItem(storageKey)
    if (value === null) return {keys,remember:false}
    const saved: unknown = JSON.parse(value)
    if (!saved || typeof saved!=='object') return {keys,remember:false}
    const fields = saved as Record<string,unknown>
    for (const provider of providers) {
      if (typeof fields[provider]==='string') keys[provider] = fields[provider].trim()
    }
    return {keys,remember:true}
  } catch {
    return {keys,remember:false}
  }
}

export function saveCredentials(keys: Keys, remember: boolean) {
  try {
    if (remember) localStorage.setItem(storageKey,JSON.stringify(keys))
    else localStorage.removeItem(storageKey)
    return true
  } catch {
    return false
  }
}

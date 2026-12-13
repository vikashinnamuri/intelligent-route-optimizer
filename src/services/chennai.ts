import type {Plan} from '../types'
import {newStop} from './demo'
import {defaultDeparture} from '../utils/time'

export function chennaiPlan(now = Date.now()): Plan {
  const timeZone = 'Asia/Kolkata'
  const address = (name: string) => name + ', Chennai, Tamil Nadu, India'
  return {
    start: {id: 'start', name: 'Mogappair West', address: address('Mogappair West')},
    stops: ['Adyar', 'Kilpauk', 'Kotturpuram', 'Sholinganallur', 'Tambaram'].map(name => ({
      ...newStop(), name, address: address(name)
    })),
    timeZone, departure: defaultDeparture(timeZone, now), vehicle: 'car',
    returnToStart: false, fixedEnd: '', avoidTolls: false
  }
}

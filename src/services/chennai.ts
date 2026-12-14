import type {Plan} from '../types'
import {newStop} from './demo'

export function chennaiPlan(): Plan {
  const timeZone = 'Asia/Kolkata'
  const address = (name: string) => name + ', Chennai, Tamil Nadu, India'
  return {
    start: {id: 'start', name: 'Mogappair West', address: address('Mogappair West')},
    stops: ['Adyar', 'Kilpauk', 'Kotturpuram', 'Sholinganallur', 'Tambaram'].map(name => ({
      ...newStop(), name, address: address(name)
    })),
    timeZone, vehicle: 'car',
    returnToStart: false, fixedEnd: '', avoidTolls: false
  }
}

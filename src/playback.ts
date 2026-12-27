export type Speed = 1 | 2 | 4
export const STEP_MS = 340

export interface Playback {
  index: number
  playing: boolean
  speed: Speed
}

type Action =
  | { type: 'toggle' }
  | { type: 'pause' }
  | { type: 'seek'; index: number }
  | { type: 'tick'; steps: number }
  | { type: 'speed'; speed: Speed }

export function initialPlayback(length: number): Playback {
  return { index: length, playing: false, speed: 1 }
}

export function updatePlayback(state: Playback, length: number, action: Action): Playback {
  switch (action.type) {
    case 'toggle':
      if (state.playing || !length) return { ...state, playing: false }
      return { ...state, index: state.index === length ? 0 : state.index, playing: true }
    case 'pause':
      return { ...state, playing: false }
    case 'seek':
      return { ...state, index: Math.min(length, Math.max(0, action.index)), playing: false }
    case 'tick': {
      if (!state.playing) return state
      const index = Math.min(length, state.index + action.steps)
      return { ...state, index, playing: index < length }
    }
    case 'speed':
      return { ...state, speed: action.speed }
  }
}

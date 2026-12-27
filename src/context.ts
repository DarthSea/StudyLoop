import { createContext, useContext } from 'react'
import type { State } from './model'

type Images = { id: string; dataUrl: string }[]
export type Apply = (transform: (state: State) => State, images?: Images, remove?: string[]) => Promise<State>
export const context = createContext<{
  state: State; apply: Apply; go: (path: string) => void; toast: (text: string, error?: boolean) => void
  setState: (state: State) => void
} | null>(null)
export function useApp() {
  const app = useContext(context)
  if (!app) throw new Error('Missing application context')
  return app
}


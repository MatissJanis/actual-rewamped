import * as api from '@actual-app/api'
import type { ServerEvents } from '@actual-app/core/types/server-events'

type Listener = (args: never) => void
const listeners = new Map<string, Set<Listener>>()

// ponytail: the API's browser build keeps `listen` private, so we tap the worker it
// creates to receive the engine's push events. Swap for `api.listen` once upstream exports it.
const NativeWorker = globalThis.Worker
globalThis.Worker = class extends NativeWorker {
  constructor(...args: ConstructorParameters<typeof Worker>) {
    super(...args)
    this.addEventListener('message', (e) => {
      if (e.data?.type === 'push') listeners.get(e.data.name)?.forEach((fn) => fn(e.data.args as never))
    })
  }
}

const ready = api.init().finally(() => {
  globalThis.Worker = NativeWorker
})

type Send = Awaited<typeof ready>['send']

/** Call any engine handler (the same ones the official Actual UI uses). */
export const send = ((...args: Parameters<Send>) => ready.then((engine) => engine.send(...args))) as Send

/** Subscribe to an engine event. Returns the unsubscribe function. */
export function listen<K extends keyof ServerEvents>(name: K, fn: (args: ServerEvents[K]) => void) {
  const set = listeners.get(name) ?? new Set()
  listeners.set(name, set)
  set.add(fn as Listener)
  return () => void set.delete(fn as Listener)
}

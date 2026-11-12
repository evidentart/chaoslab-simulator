import { SimulationRunController, type RunCallbacks, type RunTransport } from '../../application/simulation-run.js';
import type { WorkerRequest } from '../../application/worker-protocol.js';

export interface BrowserWorker {
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  addEventListener(type: 'error' | 'messageerror', listener: () => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: 'error' | 'messageerror', listener: () => void): void;
  postMessage(message: WorkerRequest): void;
  terminate(): void;
}

/** Vite requires the URL and static options directly inside the Worker constructor. */
export function createBrowserTransport(
  callbacks: RunCallbacks,
  createWorker: () => BrowserWorker = () => new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' }),
): RunTransport {
  const worker = createWorker();
  let terminated = false;
  const onMessage = (event: MessageEvent<unknown>) => callbacks.message(event.data);
  const onFailure = () => callbacks.failure();
  worker.addEventListener('message', onMessage);
  worker.addEventListener('error', onFailure);
  worker.addEventListener('messageerror', onFailure);
  return {
    post(message) {
      if (terminated) throw new Error('Worker is terminated');
      worker.postMessage(message);
    },
    terminate() {
      if (terminated) return;
      terminated = true;
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onFailure);
      worker.removeEventListener('messageerror', onFailure);
      worker.terminate();
    },
  };
}

export function createBrowserSimulationController(): SimulationRunController {
  return new SimulationRunController(createBrowserTransport, {
    schedule: (callback, delayMs) => window.setTimeout(callback, delayMs),
    cancel: (handle) => window.clearTimeout(handle),
  });
}

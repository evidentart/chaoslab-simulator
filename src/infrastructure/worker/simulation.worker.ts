import { WorkerRuntime } from './runtime.js';

const runtime = new WorkerRuntime({
  schedule: (callback, delayMs) => self.setTimeout(callback, delayMs),
  cancel: (handle) => self.clearTimeout(handle),
  now: () => self.performance.now(),
}, (message) => self.postMessage(message));

self.addEventListener('message', (event: MessageEvent<unknown>) => runtime.receive(event.data));

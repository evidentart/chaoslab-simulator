import { describe, expect, it, vi } from 'vitest';
import { createBrowserTransport, type BrowserWorker } from '../src/infrastructure/worker/worker-client.js';
import type { WorkerRequest } from '../src/application/worker-protocol.js';

type Listener = (event: MessageEvent<unknown>) => void;
class FakeWorker implements BrowserWorker {
  readonly listeners = new Map<string, Set<Listener>>();
  readonly sent: WorkerRequest[] = [];
  terminated = 0;
  throwOnPost = false;
  addEventListener(type: 'message', listener: Listener): void;
  addEventListener(type: 'error' | 'messageerror', listener: () => void): void;
  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>(); set.add(listener); this.listeners.set(type, set);
  }
  removeEventListener(type: 'message', listener: Listener): void;
  removeEventListener(type: 'error' | 'messageerror', listener: () => void): void;
  removeEventListener(type: string, listener: Listener): void { this.listeners.get(type)?.delete(listener); }
  postMessage(message: WorkerRequest): void { if (this.throwOnPost) throw new Error('clone failed'); this.sent.push(message); }
  terminate(): void { this.terminated++; }
  emit(type: string, data?: unknown): void {
    const event = new MessageEvent(type, { data });
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

describe('browser worker adapter', () => {
  it('forwards messages and errors, then removes listeners and terminates exactly once', () => {
    const worker = new FakeWorker();
    const message = vi.fn(); const failure = vi.fn();
    const transport = createBrowserTransport({ message, failure }, () => worker);
    const request = { protocolVersion: 1, type: 'cancel', runId: 1 } as const;
    transport.post(request); expect(worker.sent).toEqual([request]);
    worker.emit('message', { type: 'started' }); worker.emit('error'); worker.emit('messageerror');
    expect(message).toHaveBeenCalledWith({ type: 'started' }); expect(failure).toHaveBeenCalledTimes(2);
    transport.terminate(); transport.terminate();
    expect(worker.terminated).toBe(1);
    expect([...worker.listeners.values()].every((listeners) => listeners.size === 0)).toBe(true);
    worker.emit('message', 'late'); worker.emit('error');
    expect(message).toHaveBeenCalledTimes(1); expect(failure).toHaveBeenCalledTimes(2);
    expect(() => transport.post(request)).toThrow();
  });

  it('propagates construction and posting failures to the controller', () => {
    expect(() => createBrowserTransport({ message() {}, failure() {} }, () => { throw new Error('constructor'); })).toThrow();
    const worker = new FakeWorker(); worker.throwOnPost = true;
    const transport = createBrowserTransport({ message() {}, failure() {} }, () => worker);
    expect(() => transport.post({ protocolVersion: 1, type: 'cancel', runId: 1 })).toThrow();
    transport.terminate();
  });
});

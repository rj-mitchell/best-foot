/** Page-side client for the engine worker. */
import type { Methods, Reply } from '../worker/protocol';

const worker = new Worker(new URL('../worker/engine.worker.ts', import.meta.url), { type: 'module' });
let nextId = 1;
const pending = new Map<
  number,
  { resolve: (v: unknown) => void; reject: (e: Error) => void; progress?: (m: string) => void; first?: (v: unknown) => void }
>();

worker.onmessage = (ev: MessageEvent<Reply>) => {
  const msg = ev.data;
  const p = pending.get(msg.id);
  if (!p) return;
  if (msg.kind === 'progress') return p.progress?.(msg.message);
  if (msg.kind === 'first') return p.first?.(msg.result);
  pending.delete(msg.id);
  if (msg.kind === 'done') p.resolve(msg.result);
  else p.reject(new Error(msg.message));
};

export function call<M extends keyof Methods>(
  method: M,
  args: Methods[M]['args'],
  progress?: (message: string) => void,
  /** Called with part of the answer when the engine has some of it ready early. */
  first?: (soFar: Methods[M]['result']) => void,
): Promise<Methods[M]['result']> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, progress, first: first as (v: unknown) => void });
    worker.postMessage({ id, method, args });
  });
}

import { performance } from 'node:perf_hooks';

type Pending = { signal: AbortSignal; remove: () => void; cancel: () => void; start: () => Promise<void> };

/** One admission queue per process and configured gateway. Waiting never spends an attempt. */
export class RpcAdmission {
  #queue: Pending[] = [];
  #active = 0;
  #next = 0;
  #hold = 0;
  #timer?: ReturnType<typeof setTimeout>;
  #closed = false;
  #starting = false;
  readonly interval: number;
  readonly #now: () => number;

  constructor(interval: number, now = () => performance.now()) { this.interval = interval; this.#now = now; }
  get cooldownMs() { return Math.max(0, Math.ceil(this.#hold - this.#now())); }

  pause(ms: number) {
    this.#hold = Math.max(this.#hold, this.#now() + Math.min(ms, 253_402_300_799_000));
    this.#pump();
  }

  dispatch<T>(signal: AbortSignal, attempt: () => Promise<T>) {
    return new Promise<T | undefined>((resolve, reject) => {
      if (signal.aborted || this.#closed || this.#queue.length >= 24) { resolve(undefined); return; }
      const item: Pending = {
        signal, cancel: () => resolve(undefined), remove: () => signal.removeEventListener('abort', abort),
        start: async () => {
          try { resolve(await attempt()); }
          catch (error) { reject(error); }
        },
      };
      const abort = () => {
        const index = this.#queue.indexOf(item);
        if (index < 0) return;
        this.#queue.splice(index, 1);
        item.remove();
        item.cancel();
        this.#pump();
      };
      this.#queue.push(item);
      signal.addEventListener('abort', abort, { once: true });
      this.#pump();
    });
  }

  #pump() {
    if (this.#starting) return;
    clearTimeout(this.#timer);
    while (!this.#closed && this.#active < 2 && this.#queue.length) {
      const delay = Math.max(this.#next, this.#hold) - this.#now();
      if (delay > 0) { this.#timer = setTimeout(() => this.#pump(), Math.min(Math.ceil(delay), 2_147_483_647)); return; }
      const entry = this.#queue.shift()!;
      entry.remove();
      if (entry.signal.aborted) { entry.cancel(); continue; }
      this.#active++;
      // Invoke quota checks and fetch in this turn. Timing starts after that synchronous work.
      this.#starting = true;
      const task = entry.start();
      this.#next = this.#now() + this.interval;
      this.#starting = false;
      void task.then(() => { this.#active--; this.#pump(); });
    }
  }

  close() {
    this.#closed = true;
    clearTimeout(this.#timer);
    for (const item of this.#queue.splice(0)) { item.remove(); item.cancel(); }
  }
}

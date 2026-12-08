/**
 * Background heartbeat for hosts (from Peak Bingo): calls `fn` about every 100 ms even while the tab is hidden or
 * minimised, so a host keeps running timers for everyone else. Page timers get throttled to 1/s (or 1/min) in hidden
 * tabs; worker timers do not. Falls back to setInterval where workers are unavailable (tests, old browsers).
 */
export function startTicker(fn: () => void): () => void {
  try {
    if (typeof Worker === 'undefined') throw new Error('no worker');
    const w = new Worker(new URL('./ticker.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = () => fn();
    return () => w.terminate();
  } catch {
    const id = setInterval(fn, 100);
    return () => clearInterval(id);
  }
}

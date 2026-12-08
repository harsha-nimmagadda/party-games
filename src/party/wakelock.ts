/**
 * Keep the screen on during a match (Screen Wake Lock API). The browser drops the lock when the tab is hidden, so it
 * is re-acquired when the page becomes visible again. Silently does nothing where unsupported.
 * The match screen holds one for every match; games do not need their own.
 */
interface Sentinel {
  release(): Promise<void>;
  addEventListener(type: 'release', fn: () => void): void;
}

export class WakeLock {
  private sentinel: Sentinel | null = null;
  private wanted = false;
  private onVis = () => {
    if (this.wanted && document.visibilityState === 'visible' && !this.sentinel) void this.request();
  };

  async acquire(): Promise<void> {
    if (this.wanted) return;
    this.wanted = true;
    document.addEventListener('visibilitychange', this.onVis);
    await this.request();
  }

  private async request(): Promise<void> {
    const wl = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } }).wakeLock;
    if (!wl) return;
    try {
      const s = await wl.request('screen');
      if (!this.wanted) {
        void s.release();
        return;
      }
      this.sentinel = s;
      s.addEventListener('release', () => {
        if (this.sentinel === s) this.sentinel = null;
      });
    } catch {
      /* not allowed right now (hidden tab, battery saver): try again on the next visibility change */
    }
  }

  release(): void {
    this.wanted = false;
    document.removeEventListener('visibilitychange', this.onVis);
    const s = this.sentinel;
    this.sentinel = null;
    if (s) void s.release().catch(() => undefined);
  }
}

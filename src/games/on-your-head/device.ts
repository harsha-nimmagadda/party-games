/**
 * Full screen and sideways for the length of a turn, and back again afterwards. The browser answers late (or never), so a
 * turn that is over by then is undone on arrival: after exit() nothing stays switched on. Only undoes what it did itself.
 */
export interface DeviceEnv {
  doc: Pick<Document, 'exitFullscreen'> & { readonly fullscreenElement: Element | null; readonly fullscreenEnabled: boolean; documentElement: { requestFullscreen(): Promise<void> } };
  orientation?: { lock?(o: string): Promise<void>; unlock?(): void };
}

const browser = (): DeviceEnv => ({ doc: document, orientation: screen.orientation as DeviceEnv['orientation'] });

export class TurnDevice {
  private turn = 0;
  private full = false;
  private locked = false;

  constructor(private env: DeviceEnv = browser()) {}

  /** Call from a tap. Never throws and nothing needs to wait for it: the layout works in any orientation. */
  async enter(): Promise<void> {
    const turn = ++this.turn;
    const { doc, orientation } = this.env;
    if (doc.fullscreenEnabled && !doc.fullscreenElement) {
      try {
        await doc.documentElement.requestFullscreen();
        this.full = true;
      } catch {
        /* not allowed here */
      }
      if (turn !== this.turn) return this.undo();
    }
    if (!orientation?.lock) return;
    try {
      await orientation.lock('landscape');
      this.locked = true;
    } catch {
      /* iOS, desktop, or no full screen */
    }
    if (turn !== this.turn) this.undo();
  }

  /** The turn is over, the player left, or the screen is going away. */
  exit(): void {
    this.turn++;
    this.undo();
  }

  private undo(): void {
    const { doc, orientation } = this.env;
    if (this.locked) {
      this.locked = false;
      try {
        orientation?.unlock?.();
      } catch {
        /* ignore */
      }
    }
    if (this.full) {
      this.full = false;
      if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => undefined);
    }
  }
}

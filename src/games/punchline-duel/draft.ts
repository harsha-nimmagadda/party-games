/** What is being typed, kept per prompt until it is sent, so that a reload does not lose a joke. This tab only. */
const KEY = 'pg.punchline-duel.draft';

function read(): Record<string, string> {
  try {
    const x: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
    return typeof x === 'object' && x !== null ? (x as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function write(d: Record<string, string>): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* blocked storage: then only the text box remembers */
  }
}

export const draft = {
  get(prompt: number): string {
    const t = read()[prompt];
    return typeof t === 'string' ? t : '';
  },
  set(prompt: number, text: string): void {
    const d = read();
    if (text) d[prompt] = text;
    else delete d[prompt];
    write(d);
  },
  clear(): void {
    write({});
  },
};

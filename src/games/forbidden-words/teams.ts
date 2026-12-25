/** The two departments. Told apart by name, symbol and colour everywhere. */
export interface TeamInfo {
  name: string;
  color: string;
}

export const TEAMS: readonly [TeamInfo, TeamInfo] = [
  { name: 'Inkwells', color: '#9fc7e0' },
  { name: 'Paperclips', color: '#e9c46a' },
];

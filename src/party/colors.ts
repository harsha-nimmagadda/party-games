/**
 * Player and team colours for the party theme. Bright, saturated, readable on the dark confetti background.
 * seatColor(seat) works for any seat (big rooms go up to 100): the first 16 are hand-picked, then golden-angle hues.
 */
export const SEAT_PALETTE: readonly string[] = [
  '#ff4fa3', // pink
  '#2de2e6', // cyan
  '#ffd23f', // yellow
  '#8bf35b', // lime
  '#ff8a3d', // orange
  '#a98bff', // violet
  '#ff5e5e', // coral red
  '#4fa3ff', // sky blue
  '#f5a3ff', // orchid
  '#3dffb0', // mint
  '#ffb86b', // apricot
  '#c3f73a', // chartreuse
  '#ff7ad9', // hot magenta
  '#7ae7ff', // ice
  '#ffe08a', // butter
  '#b0ff8a', // pale lime
];

export function seatColor(seat: number): string {
  if (seat >= 0 && seat < SEAT_PALETTE.length) return SEAT_PALETTE[seat]!;
  const hue = Math.round((Math.max(0, seat) * 137.508) % 360);
  return `hsl(${hue} 90% 66%)`;
}

/** Up to 6 teams. Use teamColor(i) / TEAM_NAMES[i] everywhere so every game shows the same team identities. */
export const TEAM_COLORS = ['#ff4fa3', '#2de2e6', '#ffd23f', '#8bf35b', '#ff8a3d', '#a98bff'] as const;
export const TEAM_NAMES = ['Pink', 'Cyan', 'Gold', 'Lime', 'Orange', 'Violet'] as const;
export const MAX_TEAMS = 6;

export function teamColor(team: number): string {
  return TEAM_COLORS[((team % MAX_TEAMS) + MAX_TEAMS) % MAX_TEAMS]!;
}
export function teamName(team: number): string {
  return TEAM_NAMES[((team % MAX_TEAMS) + MAX_TEAMS) % MAX_TEAMS]!;
}

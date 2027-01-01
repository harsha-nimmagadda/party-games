/** Roles and sentences: what a card says, how a vote ended, and the story at the end. Plain data in, plain text out. */
import { shortList, tally } from '../_secret/count';
import type { Seat } from '../types';
import { HEALER, HUNTER, NONE, SEER, SKIP, VILLAGER, WOLF, type LogEntry, type WWPriv, type WWPub } from './engine';

export interface RoleInfo {
  name: string;
  many: string;
  side: 'village' | 'wolves';
  /** What the role is for. One line, about the same length for all. */
  goal: string;
}

export const ROLE_INFO: RoleInfo[] = [
  { name: 'Villager', many: 'Villagers', side: 'village', goal: 'Find the werewolves by day and vote them out of the village.' },
  { name: 'Werewolf', many: 'Werewolves', side: 'wolves', goal: 'Hunt with your pack by night. By day, pass for a villager.' },
  { name: 'Seer', many: 'Seers', side: 'village', goal: 'Each night, learn whether one player is a werewolf or not.' },
  { name: 'Healer', many: 'Healers', side: 'village', goal: 'Each night, keep one player safe. Never the same twice in a row.' },
  { name: 'Hunter', many: 'Hunters', side: 'village', goal: 'If you are killed or banished, you shoot one last arrow.' },
];

type Name = (s: Seat) => string;

export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/** "a werewolf", "the seer": the village has one of each power. */
export const aRole = (r: number): string => `${r === WOLF || r === VILLAGER ? 'a' : 'the'} ${ROLE_INFO[r]!.name.toLowerCase()}`;
export const setupList = (setup: number[]): string => {
  const parts = [WOLF, SEER, HEALER, HUNTER, VILLAGER].filter((r) => setup[r]! > 0).map((r) => plural(setup[r]!, ROLE_INFO[r]!.name.toLowerCase(), ROLE_INFO[r]!.many.toLowerCase()));
  return shortList(parts, parts.length);
};

export interface Face {
  role: number;
  title: string;
  /** Always three paragraphs, whatever the role: what you do, what came of it, what you remember. */
  lines: [string, string, string];
}

/** The inside of the card. Every role gets a title and three paragraphs in every phase. */
export function cardFace(pub: WWPub, q: WWPriv, me: Seat, name: Name): Face {
  const info = ROLE_INFO[q.r]!;
  const names = (seats: Seat[]): string => shortList(seats.map(name), 99);
  const face = (a: string, b: string, c: string): Face => ({ role: q.r, title: info.name, lines: [a, b, c] });
  if (!pub.alive[me]) {
    if (!q.all) return face('You are out of the game. Keep quiet and watch.', 'The roles of the others stay hidden from you.', `You still win with ${info.side === 'wolves' ? 'the pack' : 'the village'}.`);
    const of = (r: number): Seat[] => q.all!.flatMap((x, i) => (x === r ? [i] : []));
    const powers = [SEER, HEALER, HUNTER].filter((r) => of(r).length).map((r) => `${ROLE_INFO[r]!.name}: ${names(of(r))}.`);
    return face(`Werewolves: ${names(of(WOLF))}.`, powers.join(' ') || 'Nobody has a power.', 'All the others are villagers. Keep quiet and watch.');
  }
  const pack = q.pack ?? [];
  const mates = pack.filter((w) => w !== me && pub.alive[w]);
  const packLine = mates.length ? `Your pack: ${names(mates)}.` : pack.length > 1 ? 'The rest of your pack is gone.' : 'You are the only werewolf.';
  const known = (c: string): Seat[] => [...(q.checks ?? '')].flatMap((x, i) => (x === c && i !== q.look ? [i] : []));
  const seen = [known('w').length ? `Werewolf: ${names(known('w'))}.` : '', known('v').length ? `No werewolf: ${names(known('v'))}.` : ''].filter(Boolean).join(' ') || 'You have not found out anything before.';

  if (pub.phase !== 'night') {
    const third = { [WOLF]: packLine, [SEER]: seen, [HEALER]: 'You may guard yourself as well.', [HUNTER]: 'Nobody knows it before your arrow flies.' }[q.r] ?? 'You have no powers, only your eyes and ears.';
    return face(info.goal, `You win with ${info.side === 'wolves' ? 'the pack' : 'the village'}.`, third);
  }

  const pick = q.pick ?? NONE;
  const home = pick === me || pick === SKIP;
  const last = q.last ?? NONE;
  const before = last >= 0 && last !== me ? name(last) : null;
  switch (q.r) {
    case WOLF: {
      const aims = q.aims ?? [];
      const live = pack.flatMap((w, i) => (pub.alive[w] ? [aims[i] ?? NONE] : []));
      const t = tally(pub.n, live, live.map((_, i) => i));
      const on = t.counts.flatMap((c, i) => (c ? [{ i, c }] : [])).sort((a, b) => b.c - a.c);
      const wait = live.filter((a) => a === NONE).length;
      const parts = [...on.map(({ i, c }) => `${name(i)} ${c}`), live.some((a) => a === SKIP) ? `nobody ${live.filter((a) => a === SKIP).length}` : '', wait ? `still choosing ${wait}` : ''].filter(Boolean);
      const mine = pick === NONE ? '' : home ? 'You stay home and hunt nobody. ' : pack.includes(pick) ? `${name(pick)} is in your pack, so you hunt nobody. ` : '';
      return face('Choose somebody to hunt. Whoever most of the pack choose is hunted; chance settles a tie.', `${mine}${live.length > 1 ? `The pack so far: ${parts.join(', ')}.` : mine ? '' : pick === NONE ? 'You have not chosen yet.' : `You hunt ${name(pick)}.`}`.trim(), packLine);
    }
    case SEER: {
      const look = q.look ?? -1;
      const got = look >= 0 ? `${name(look)} is ${q.checks?.[look] === 'w' ? 'a werewolf' : 'not a werewolf'}.${pick !== look ? ' You look only once a night.' : ''}` : home ? 'You stay home and learn nothing.' : 'You have not looked at anybody yet.';
      return face('Choose somebody. You learn whether they are a werewolf.', got, seen);
    }
    case HEALER: {
      const barred = q.bar ?? -1;
      const who = (s: Seat): string => (s === me ? 'yourself' : name(s));
      const got = pick < 0 ? 'You guard nobody yet.' : pick === barred ? `You guarded ${who(pick)} last night, so tonight this guards nobody. You can still choose again.` : `You guard ${who(pick)} tonight.`;
      return face('Choose somebody to keep safe. Your own house counts.', got, barred >= 0 ? `Not ${who(barred)}: you guarded ${barred === me ? 'your own house' : 'them'} last night.` : 'Tonight you are free to guard anybody.');
    }
    default: {
      const got = pick === NONE ? 'You suspect nobody yet.' : home ? 'You stay home and suspect nobody.' : `You suspect ${name(pick)}. Nobody else sees this.`;
      return face('Choose somebody you suspect. The story at the end tells who had the best nose.', got, before ? `Last night you suspected ${before}.` : q.r === HUNTER ? 'Your bow is ready, should they come for you.' : 'You have no powers, only your nose.');
    }
  }
}

/** How a vote went, in one line: why somebody was banished, or why not. */
export function voteLine(votes: number[], of: number, out: Seat, majority: boolean | null, name: Name): string {
  const voters = votes.map((_, i) => i);
  const { top, leaders } = tally(votes.length, votes, voters);
  const need = Math.floor(of / 2) + 1;
  if (out >= 0) return `${name(out)} had ${top} of ${plural(of, 'vote', 'votes')}.`;
  if (top === 0) return 'Nobody voted for anyone.';
  if (leaders.length > 1) return `A tie: ${shortList(leaders.map(name))} had ${plural(top, 'vote', 'votes')} each.`;
  return `${name(leaders[0]!)} had ${plural(top, 'vote', 'votes')}${majority === false ? '' : `, but ${need} of ${of} were needed`}.`;
}

/** Who voted for whom, most votes first; those who voted for nobody last. */
export function voteGroups(votes: number[], alive: (s: Seat) => boolean): { target: Seat; voters: Seat[] }[] {
  const groups = new Map<Seat, Seat[]>();
  votes.forEach((v, i) => {
    if (v === NONE && !alive(i)) return;
    const t = v >= 0 ? v : -1;
    groups.set(t, [...(groups.get(t) ?? []), i]);
  });
  return [...groups].map(([target, voters]) => ({ target, voters })).sort((a, b) => Number(a.target < 0) - Number(b.target < 0) || b.voters.length - a.voters.length || a.target - b.target);
}

/** What became of everybody, for the final list. */
export function fate(pub: WWPub, s: Seat, name: Name): string {
  for (const e of pub.log ?? []) {
    if (e.x !== s) continue;
    if (e.k === 'n') return `killed in night ${e.d}`;
    if (e.k === 'v') return `banished on day ${e.d}`;
    if (e.k === 's') return `shot by ${name(e.by)}`;
    if (e.k === 'l') return 'left the match';
  }
  return pub.gone[s] ? 'left the match' : pub.alive[s] ? 'survived' : 'out';
}

export interface Chapter {
  title: string;
  night: boolean;
  lines: string[];
  /** Votes of that day, if they were kept. */
  votes?: number[];
}

/** The story, night by night. Everything is revealed by now. */
export function story(pub: WWPub, name: Name): Chapter[] {
  const out: Chapter[] = [];
  const at = (night: boolean, d: number): Chapter => {
    const title = d === 0 ? 'Before the first night' : `${night ? 'Night' : 'Day'} ${d}`;
    const last = out[out.length - 1];
    if (last?.title === title) return last;
    out.push({ title, night, lines: [] });
    return out[out.length - 1]!;
  };
  const seat = (r: number): Seat => pub.roles.indexOf(r);
  const was = (s: Seat): string => `${name(s)}, ${aRole(pub.roles[s]!)},`;
  const pack = pub.setup[WOLF] === 1 ? 'The werewolf' : 'The wolves';
  for (const e of pub.log ?? []) tell(e);
  return out;

  function tell(e: LogEntry): void {
    if (e.k === 'n') {
      const c = at(true, e.d);
      c.lines.push(e.w < 0 ? `${pack} hunted nobody.` : `${pack} chose ${name(e.w)}${e.t ? ', though the pack was split' : ''}.`);
      if (e.g >= 0) {
        const h = seat(HEALER);
        c.lines.push(`The healer guarded ${e.g === h ? 'their own house' : name(e.g)}${e.g === e.w ? ', and that saved a life' : ''}.`);
      }
      if (e.c >= 0) c.lines.push(`The seer looked at ${name(e.c)}: ${pub.roles[e.c] === WOLF ? 'a werewolf' : 'not a werewolf'}.`);
      c.lines.push(e.x >= 0 ? `${was(e.x)} did not wake up.` : 'Nobody was killed.');
    } else if (e.k === 'v') {
      const c = at(false, e.d);
      c.lines.push(e.v.length ? voteLine(e.v, e.of, e.x, pub.majority, name) : '');
      c.lines = c.lines.filter(Boolean);
      c.lines.push(e.x >= 0 ? `${was(e.x)} was banished.` : 'Nobody was banished.');
      if (e.v.length) c.votes = e.v;
    } else if (e.k === 's') {
      (out[out.length - 1] ?? at(false, e.d)).lines.push(e.x < 0 ? `${name(e.by)}, the hunter, did not shoot.` : `${name(e.by)}, the hunter, shot ${name(e.x)}, ${aRole(pub.roles[e.x]!)}.`);
    } else at(e.n, e.d).lines.push(`${was(e.x)} left the village.`);
  }
}

/** Best nose: most right hunches, then the better rate. Null if nobody ever pointed at a wolf. */
export function bestNose(pub: WWPub): { seats: Seat[]; hit: number; all: number } | null {
  if (!pub.nose) return null;
  const [hit, all] = pub.nose;
  const seats = hit.flatMap((h, i) => (h > 0 && !pub.gone[i] ? [i] : [])).sort((a, b) => hit[b]! - hit[a]! || all[a]! - all[b]!);
  const top = seats[0];
  if (top === undefined) return null;
  return { seats: seats.filter((s) => hit[s] === hit[top] && all[s] === all[top]), hit: hit[top]!, all: all[top]! };
}

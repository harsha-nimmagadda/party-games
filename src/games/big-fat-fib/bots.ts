/**
 * Bots: three characters, told apart by the fibs they write and by how they read the labels.
 *
 * They play fair. A bot sees the same two things as a person in its seat: the public view and its own private view
 * (`botPick` gets nothing else, so it cannot know the true answer or an author). For writing it may look into the box of
 * ready-made fibs, never at the answer. For picking it does NOT use that box, or it would know which labels are fibs: it
 * only reads the labels, with the kind of hunch a person has (does it fit the sentence, is it trying to be funny).
 *
 *   easy    often writes something silly, and falls for silly and long labels.
 *   normal  writes an ordinary fib, now and then a silly one, and has a rough feeling for odd labels.
 *   hard    writes one of the most believable fibs, and rarely falls for a label that does not fit.
 */
import type { BotLevel, Rng } from '../types';
import { norm } from './match';
import { BLANK } from './questions';
import type { BFView } from './engine';

const DAFT = [
  'a haunted spoon', 'seven confused geese', 'my uncle\'s left sock', 'a very tired wizard', 'grandma\'s bagpipes', 'an invisible sandwich', 'glitter and regret', 'a polite volcano', 'two raccoons in a coat', 'the ghost of a potato',
  'disco ducks', 'a nervous cactus', 'soup with opinions', 'a ninja hamster', 'fourteen angry bees', 'a wobbly pirate', 'dad jokes', 'a moustache for dogs', 'the world\'s worst trumpet', 'pudding, lots of it',
  'a robot called Kevin', 'cheese in disguise', 'a dancing dentist', 'moon pants', 'a singing toilet', 'somebody\'s lost tooth', 'emergency pancakes', 'a grumpy mermaid', 'the king\'s pajamas', 'jelly with a job',
];

/** Words that belong to jokes more than to museums. */
const FUNNY = /\b(haunted|ghosts?|zombies?|wizards?|ninjas?|pirates?|mermaids?|robots?|disco|glitter|pajamas?|pants|underpants|socks?|toilets?|poop|poo|farts?|butts?|bums?|snot|burps?|pancakes?|pudding|jelly|noodles?|waffles?|pickles?|bananas?|potato(es)?|unicorns?|dragons?|aliens?|dinosaurs?|angry|grumpy|nervous|confused|tired|polite|wobbly|invisible|singing|dancing|silly|crazy|funny|stupid|regrets?|sandwich(es)?|sausages?|toasters?|hamsters?|karaoke|gnomes?|hats?|lunch|giggles?|wobble|tiny|fridge|bathtub|hairdresser|toothbrush|homework|business card|uncles?|aunts?|grandmas?|grandpas?|mums?|moms?|dads?|kevin|bob|dave|lol|haha|hehe)\b/i;

/** 0 = a label that could hang in any museum; higher = more like a made-up one. Reads only the words on show. */
export function suspicion(text: string, prompt: string): number {
  const t = text.toLowerCase();
  const before = prompt.slice(0, prompt.indexOf(BLANK)).trimEnd();
  const after = prompt.slice(prompt.indexOf(BLANK) + BLANK.length);
  const words = t.split(/\s+/);
  let s = 0;
  if (FUNNY.test(t)) s += 1.6;
  if (/\b(my|your|our|me|you|somebody|lots)\b/.test(t)) s += 1.5;
  if (/[!?]|(.)\1\1/.test(t)) s += 1.2;
  s += Math.max(0, words.length - 2) * 0.8;
  // The sentence around the blank.
  const first = words[0]!;
  const wantsNumber = /^ (years|hearts|minutes|days|different words)\b/.test(after);
  const isNumber = /^[\d,.]+$/.test(t);
  if (wantsNumber !== isNumber && (wantsNumber || isNumber)) s += 2.5;
  const art = before.match(/\b(a|an)\s*["“]?$/i)?.[1]?.toLowerCase();
  if (art) {
    if (/^(a|an|the|two|some)$/.test(first)) s += 1.5;
    if ((art === 'an') !== /^[aeiou]/.test(first)) s += 1.1;
    if (/[^s']s$/.test(words[words.length - 1]!) && words.length < 4) s += 0.9;
  }
  const said = new Set(prompt.toLowerCase().split(/[^\p{L}\d]+/u).map(norm));
  if (words.some((w) => w.length > 3 && said.has(norm(w)))) s += 0.8;
  return s;
}

/** A fib for this fact. `box`: the ready-made ones, most believable first (see fibBox). */
export function botFib(box: readonly string[], seat: number, round: number, level: BotLevel, rng: Rng): string {
  const daft = () => DAFT[rng.int(DAFT.length)]!;
  if (!box.length) return daft();
  // Two bots at one table start from different fibs; that much they can arrange without seeing each other's.
  const at = (from: number, n: number) => box[from + ((seat + round) % Math.max(1, Math.min(n, box.length - from)))] ?? daft();
  if (level === 'easy') return rng.next() < 0.6 ? daft() : at(Math.max(0, box.length - 2), 2);
  if (level === 'hard') return at(0, 3);
  return rng.next() < 0.2 ? daft() : at(1, 4);
}

/** How strongly a level is put off by a suspicious label (negative: drawn to it), its weakness for long labels, and how moody it is. */
const READ: Record<BotLevel, { doubt: number; flashy: number; mood: number }> = {
  easy: { doubt: -1.2, flashy: 0.09, mood: 0.8 },
  normal: { doubt: 0.2, flashy: 0, mood: 0.9 },
  hard: { doubt: 2, flashy: -0.02, mood: 0.5 },
};

/** The label this bot believes (an index), from what its seat can see. -1 if there is nothing to pick. */
export function botPick(view: BFView, level: BotLevel, rng: Rng): number {
  const { pub, priv } = view;
  const { doubt, flashy, mood } = READ[level];
  let best = -1;
  let top = -Infinity;
  pub.answers.forEach((a, i) => {
    if (i === priv?.mine) return;
    const gut = -Math.log(-Math.log(Math.min(0.999999, Math.max(1e-6, rng.next()))));
    const v = mood * gut - doubt * suspicion(a, pub.prompt) + flashy * a.length;
    if (v > top) {
      top = v;
      best = i;
    }
  });
  return best;
}

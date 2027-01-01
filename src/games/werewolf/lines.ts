/** The narrator's lines (all written for this game). `x` = the player the line is about, `h` = the hunter. */
import type { EvKind } from './engine';

type Line = (x: string, h: string) => string;

export const LINES: Record<EvKind, Line[]> = {
  killed: [
    (x) => `The rooster crows, but ${x} does not wake. Claw marks lead into the forest.`,
    (x) => `Morning fog lifts over the square. ${x} was found by the well, never to rise again.`,
    (x) => `A howl echoed before sunrise. When the village gathered, ${x} was missing for good.`,
    (x) => `The baker’s bell rings out in alarm: ${x} has fallen to the beasts in the night.`,
    (x) => `Muddy pawprints stop at ${x}’s door. The village has lost one of its own.`,
    (x) => `The candles burned low, and so did ${x}’s luck. The wolves fed well tonight.`,
  ],
  // Neutral on purpose: the line must not hint at a healer's rescue or a pack that held back.
  peace: [
    () => 'The sun rises over a quiet village. No claw marks anywhere, for now.',
    () => 'Morning comes, and no door has given way. Nobody was lost tonight.',
    () => 'A long, uneasy night ends with every bed still warm.',
    () => 'Birdsong, fresh bread and no bad news. Do not let it lull you to sleep.',
    () => 'The night was kind to the village. Nobody can say why.',
    () => 'Dawn breaks, and every door is whole. Suspicious, isn’t it?',
  ],
  voted: [
    (x) => `The village has spoken. ${x} is marched past the last house and banished forever.`,
    (x) => `With a heavy heart, the crowd points at ${x}. Their story ends at the village gate.`,
    (x) => `Hands rise, voices fall. ${x} is cast out into the dark woods.`,
    (x) => `${x} pleads one last time, but the vote is final. Farewell, ${x}.`,
    (x) => `The verdict is in: ${x} must leave. The village holds its breath.`,
    (x) => `By order of the village, ${x} is sent away. Was it the right call?`,
  ],
  novote: [
    () => 'Arguments go round in circles. Everyone shuffles home.',
    () => 'The village cannot agree. Night falls on a crowd that trusts no one.',
    () => 'Nobody is banished today. Somewhere in the crowd, somebody smiles.',
    () => 'Many doubts and no verdict. Everyone lives to argue another day.',
    () => 'The town crier throws up his hands: nobody is banished today.',
    () => 'The gate stays shut, and the sun goes down.',
  ],
  shot: [
    (x, h) => `With a final breath, ${h} the Hunter looses an arrow. ${x} falls.`,
    (x, h) => `${h} the Hunter will not go alone: ${x} is taken down in the same breath.`,
    (x, h) => `An arrow whistles through the square. ${h}’s last shot finds ${x}.`,
    (x, h) => `${h} draws the bow one last time. ${x} never saw it coming.`,
    (x, h) => `The Hunter’s aim is true even now: ${h} takes ${x} along.`,
    (x, h) => `Twang! ${h}, the Hunter, makes their final choice: ${x}.`,
  ],
  noshot: [
    (_x, h) => `${h} the Hunter lowers the bow and lets the village decide.`,
    (_x, h) => `${h} the Hunter fades away without firing a shot.`,
    (_x, h) => `The bow stays silent. ${h} the Hunter trusts the others to finish the job.`,
    (_x, h) => `${h} the Hunter waits too long. The arrow never flies.`,
    (_x, h) => `${h} the Hunter spares everyone. Merciful, or mistaken?`,
    (_x, h) => `No arrow from ${h} the Hunter today.`,
  ],
  left: [
    (x) => `${x} packed a bag and slipped out of the village.`,
    (x) => `${x} wandered off into the hills and is not coming back.`,
    (x) => `${x} has left the village for good.`,
    (x) => `${x} quietly leaves the game.`,
    (x) => `${x} vanished from the village.`,
    (x) => `${x} is gone. Nobody saw them leave.`,
  ],
};

export const NIGHTFALL = [
  'Night falls. Everyone goes home, and keeps their card to themselves.',
  'The moon climbs over the rooftops. The village goes to sleep.',
  'Lanterns go out one by one. Something stirs in the forest.',
  'Darkness settles in. Somewhere, a twig snaps.',
  'The owls take over the night shift. Sleep tight, if you can.',
  'Shutters close, the wind howls, and the village dreams uneasy dreams.',
];

/** The same, short, for the sky. */
export const NIGHT_SIGNS = ['The village sleeps', 'The moon climbs', 'The lanterns go out', 'A twig snaps', 'An owl calls', 'The shutters close'];

export const WIN_LINES = {
  village: 'The last werewolf is unmasked. The village sleeps soundly at last!',
  wolves: 'The howling grows louder as the last lights go out. The werewolves rule the village now.',
};

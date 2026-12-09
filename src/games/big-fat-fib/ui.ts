/**
 * Big Fat Fib UI (party kit). Every phone writes its own lie and picks its own answer.
 * Persistent pieces: the lie TextEntry (typing survives updates) and the reveal cards (built once per answer, so the
 * drama animation plays once and likes update in place). Spectators (viewer null) watch everything public.
 */
import { avatar, bigButton, burstConfetti, injectStyle, note, PartyScreen, promptCard, scoreboard, TextEntry, VoteGrid } from '../../party/kit';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { FOOL_PTS, LIE_MAX, TRUTH_PTS, type BFAction, type BFPriv, type BFPub, type BFSettings, type BFView, type RevealItem } from './engine';
import { BLANK } from './questions';

const CSS = `
.bff .pk-prompt-main { font-size: clamp(1.15rem, 5.2vw, 1.7rem); line-height: 1.25; }
.bff .bff-blank { display: inline-block; min-width: 3.2em; border-bottom: 4px solid var(--accent); color: var(--accent); padding: 0 4px; }
.bff .bff-blank.filled { border-bottom-color: var(--good); color: var(--good); animation: bff-pop .5s ease-out; }
.bff .bff-warn { margin: 0 0 10px; padding: 10px 14px; border-radius: 14px; background: rgba(255, 94, 122, .18); border: 2px solid var(--danger); font-weight: 800; text-align: center; animation: bff-shake .45s; }
.bff .bff-tools { display: flex; justify-content: center; margin-top: 10px; }
.bff .bff-mylie { text-align: center; margin: 4px 0 12px; }
.bff .bff-mylie b { display: block; font-size: 1.4rem; font-family: var(--font-display); color: var(--accent); overflow-wrap: anywhere; }
.bff .bff-who { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; margin-top: 12px; }
.bff .bff-who .pk-avatar { transition: opacity .3s; }
.bff .bff-who .wait { opacity: .3; }
.bff .bff-cards { display: flex; flex-direction: column-reverse; gap: 10px; }
.bff .bff-cards.final { flex-direction: column; }
.bff .bff-card { position: relative; padding: 12px 14px; border-radius: 16px; background: var(--panel); border: 2px solid var(--border); animation: bff-in .5s ease-out both; }
.bff .bff-card.lie { border-color: var(--danger); }
.bff .bff-card.truth { border-color: var(--good); background: rgba(61, 220, 132, .16); }
.bff .bff-card.quiet, .bff .bff-card.quiet .bff-stamp { animation: none; }
.bff .bff-ans { font-family: var(--font-display); font-weight: 900; font-size: 1.25rem; overflow-wrap: anywhere; padding-right: 76px; }
.bff .bff-stamp { position: absolute; top: 10px; right: 10px; font-weight: 900; font-size: .8rem; letter-spacing: .1em; padding: 3px 8px; border-radius: 8px; transform: rotate(8deg); border: 2px solid currentColor; animation: bff-stamp .35s .35s ease-out both; }
.bff .lie .bff-stamp { color: var(--danger); }
.bff .truth .bff-stamp { color: var(--good); }
.bff .bff-line { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 8px; font-size: .9rem; color: var(--dim); font-weight: 700; }
.bff .bff-line .pts { color: var(--accent); font-weight: 900; }
.bff .bff-like { margin-left: auto; min-height: 36px; min-width: 56px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-weight: 800; cursor: pointer; }
.bff .bff-like.on { background: rgba(255, 210, 63, .2); border-color: var(--accent); }
.bff .bff-like:disabled { cursor: default; opacity: .7; }
.bff .bff-section { margin: 14px 0 6px; font-weight: 900; text-transform: uppercase; letter-spacing: .1em; font-size: .75rem; color: var(--dim); }
@keyframes bff-in { from { opacity: 0; transform: translateY(14px) scale(.96); } to { opacity: 1; transform: none; } }
@keyframes bff-stamp { from { opacity: 0; transform: rotate(8deg) scale(2.2); } to { opacity: 1; transform: rotate(8deg) scale(1); } }
@keyframes bff-pop { 0% { transform: scale(.6); } 70% { transform: scale(1.15); } 100% { transform: scale(1); } }
@keyframes bff-shake { 0%, 100% { transform: none; } 25% { transform: translateX(-6px); } 75% { transform: translateX(6px); } }
@media (prefers-reduced-motion: reduce) { .bff .bff-card, .bff .bff-stamp, .bff .bff-warn, .bff .bff-blank.filled { animation: none; } }
`;

export function createUI(ctx: UICtx<BFAction, BFSettings>): GameUI<BFPub, BFPriv> {
  injectStyle('big-fat-fib', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'bff' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  const names = (ss: Seat[]) => (ss.length <= 2 ? ss.map(name).join(' & ') : `${ss.slice(0, -1).map(name).join(', ')} & ${name(ss[ss.length - 1]!)}`);

  const entry = new TextEntry({ max: LIE_MAX, placeholder: 'Your believable lie…', submitText: 'Lie!', onSubmit: (text) => ctx.act({ t: 'lie', text }), clearOnSubmit: false });
  const warnEl = h('p', { class: 'bff-warn', text: "That's actually the truth! Write a lie." });
  const whoEl = h('div', { class: 'bff-who' });
  const cardsEl = h('div', { class: 'bff-cards' });
  const cards = new Map<number, { el: HTMLElement; like: HTMLButtonElement | null }>();
  let bodyKey = '';
  let roundKey = '';
  let lastWarn = 0;
  let shownCount = 0;
  let sel: number | null = null;
  let overDone = false;

  function promptNode(text: string, fill: string | null): HTMLElement {
    const i = text.indexOf(BLANK);
    const blank = h('span', { class: `bff-blank${fill ? ' filled' : ''}`, text: fill ?? ' ' });
    if (i < 0) return h('span', null, text, ' ', blank);
    return h('span', null, text.slice(0, i), blank, text.slice(i + BLANK.length));
  }

  function waiting(flags: boolean[], gone: boolean[]): void {
    whoEl.replaceChildren(
      ...players
        .filter((p) => !gone[p.seat])
        .map((p) => {
          const a = avatar(p.name, p.seat, 'sm');
          if (!flags[p.seat]) a.classList.add('wait');
          a.title = p.name;
          return a;
        }),
    );
  }

  function card(pub: BFPub, r: RevealItem, viewer: Seat | null, quiet: boolean): HTMLElement {
    let c = cards.get(r.a);
    if (!c) {
      const el = h('div', { class: `bff-card ${r.truth ? 'truth' : 'lie'}${quiet ? ' quiet' : ''}` });
      const lines: HTMLElement[] = [];
      const fooled = r.pickers.length;
      if (r.truth) {
        lines.push(h('div', { class: 'bff-line' }, fooled ? h('span', { text: 'Found it:' }) : h('span', { text: 'Nobody found the truth!' }), ...r.pickers.map((s) => avatar(name(s), s, 'sm')), fooled ? h('span', { class: 'pts', text: `+${pub.round >= pub.rounds ? TRUTH_PTS * 2 : TRUTH_PTS}` }) : null));
      } else {
        lines.push(h('div', { class: 'bff-line' }, h('span', { text: fooled ? 'Fooled:' : 'Fooled nobody' }), ...r.pickers.map((s) => avatar(name(s), s, 'sm'))));
      }
      let like: HTMLButtonElement | null = null;
      const byLine = r.truth
        ? null
        : h('div', { class: 'bff-line' }, ...r.authors.map((s) => avatar(name(s), s, 'sm')), h('span', { text: `A fib by ${names(r.authors)}` }), fooled ? h('span', { class: 'pts', text: `+${fooled * FOOL_PTS}` }) : null);
      if (!r.truth) {
        like = h('button', { class: 'bff-like', attrs: { type: 'button', 'aria-label': 'Like this lie' }, on: { click: () => ctx.act({ t: 'like', a: r.a }) } });
        byLine!.append(like);
      }
      el.append(h('div', { class: 'bff-ans', text: pub.answers[r.a] ?? '' }), h('span', { class: 'bff-stamp', text: r.truth ? 'TRUTH' : 'LIE' }), ...lines, byLine ?? '');
      c = { el, like };
      cards.set(r.a, c);
    }
    if (c.like) {
      const mineL = viewer !== null && r.likes.includes(viewer);
      c.like.textContent = `👍 ${r.likes.length}`;
      c.like.classList.toggle('on', mineL);
      c.like.disabled = viewer === null || mineL || r.authors.includes(viewer) || pub.gone[viewer] === true;
    }
    return c.el;
  }

  function render(view: BFView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = view;
    const rk = `${pub.round}`;
    if (rk !== roundKey) {
      roundKey = rk;
      entry.clear();
      entry.setDisabled(false);
      cards.clear();
      cardsEl.replaceChildren();
      lastWarn = 0;
      shownCount = 0;
      sel = null;
    }
    const final = pub.round >= pub.rounds;
    scr.setHeader(`Round ${pub.round} of ${pub.rounds}${final && pub.phase !== 'over' ? ' · FINAL ×2' : ''}`, LABEL[pub.phase]);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    const me = viewer !== null && !pub.gone[viewer] ? viewer : null;

    switch (pub.phase) {
      case 'write': {
        scr.setPrompt(promptCard('Fill the blank with a lie', promptNode(pub.prompt, null), { sub: 'The real answer is hiding. Make yours sound just as true.' }));
        waiting(pub.written, pub.gone);
        const writing = me !== null && priv !== null && priv.lie === null && canAct;
        const key = `w:${pub.round}:${writing ? 'in' : priv?.lie ? 'done' : 'watch'}`;
        if (priv && priv.warn > lastWarn) {
          lastWarn = priv.warn;
          warnEl.hidden = false;
          warnEl.style.animation = 'none';
          void warnEl.offsetWidth;
          warnEl.style.animation = '';
          ctx.sound('error');
          entry.focus();
        }
        if (key !== bodyKey) {
          bodyKey = key;
          if (writing) {
            warnEl.hidden = lastWarn === 0;
            scr.setBody(warnEl, entry.el, h('div', { class: 'bff-tools' }, bigButton('🎲 Lie for me', () => ctx.act({ t: 'auto' }), { variant: 'ghost', sub: 'Uses a ready-made fib' })), whoEl);
          } else if (priv?.lie) {
            scr.setBody(h('div', { class: 'bff-mylie' }, h('span', { text: 'Your lie' }), h('b', { text: priv.lie })), note('Waiting for the other liars…', { pulse: true }), whoEl);
          } else scr.setBody(note('Everyone is writing a lie…', { pulse: true }), whoEl);
          scr.setFooter();
        }
        return;
      }

      case 'pick': {
        scr.setPrompt(promptCard('Which one is TRUE?', promptNode(pub.prompt, null), { sub: final ? 'Final round: the truth is worth double!' : 'Find the truth, dodge the lies.' }));
        waiting(pub.picked, pub.gone);
        const mine = priv?.mine ?? -1;
        const picked = priv && priv.pick >= 0 ? priv.pick : null;
        const choosing = me !== null && priv !== null && picked === null && canAct;
        const grid = new VoteGrid(players, {
          onPick: (ids) => {
            sel = ids[0] ?? null;
            ctx.sound('click');
            rerender();
          },
        });
        grid.update({
          options: pub.answers.map((t, i) => ({ id: i, label: t, sub: i === mine ? 'your lie' : undefined, disabled: i === mine })),
          selected: picked !== null ? [picked] : sel !== null ? [sel] : [],
          disabled: !choosing,
        });
        bodyKey = '';
        scr.setBody(grid.el, picked !== null ? note('Locked in. Waiting for the others…', { pulse: true }) : me === null ? note('Players are hunting for the truth…', { pulse: true }) : null, whoEl);
        scr.setFooter(choosing ? bigButton(sel === null ? 'Tap the answer you believe' : 'Lock it in', () => sel !== null && ctx.act({ t: 'pick', a: sel }), { variant: 'primary', disabled: sel === null || sel === mine }) : null);
        return;
      }

      case 'reveal':
      case 'result':
      case 'over': {
        const truth = pub.reveals.find((r) => r.truth);
        const fill = truth ? (pub.answers[truth.a] ?? '') : null;
        if (pub.phase === 'over') {
          const top = Math.max(...pub.scores);
          const winners = players.filter((p) => pub.scores[p.seat] === top && top > 0);
          const likeTop = Math.max(...pub.liked);
          const funniest = likeTop > 0 ? players.filter((p) => pub.liked[p.seat] === likeTop) : [];
          scr.setPrompt(promptCard('Game over', winners.length ? `${winners.map((p) => p.name).join(' & ')} win${winners.length === 1 ? 's' : ''}!` : 'Nobody scored!', { sub: funniest.length ? `Funniest fibber: ${funniest.map((p) => p.name).join(' & ')} (👍 ${likeTop})` : 'Thanks for playing!', tone: 'good' }));
          if (!overDone) {
            overDone = true;
            ctx.sound('win');
            if (viewer !== null && winners.some((p) => p.seat === viewer)) burstConfetti();
          }
          bodyKey = 'over';
          scr.setBody(scoreboard(players, pub.scores, { me: ctx.localSeats.length === 1 ? ctx.localSeats[0] : null }));
          scr.setFooter();
          return;
        }
        scr.setPrompt(promptCard(pub.phase === 'reveal' ? 'The reveal' : 'The truth', promptNode(pub.prompt, fill), { tone: fill ? 'good' : 'normal' }));
        if (pub.phase === 'reveal') {
          // New cards (newest on top), one sound per new step.
          if (pub.reveals.length > shownCount) {
            const newest = pub.reveals[pub.reveals.length - 1]!;
            shownCount = pub.reveals.length;
            if (newest.truth) {
              ctx.sound('win');
              if (viewer !== null && newest.pickers.includes(viewer)) burstConfetti();
            } else ctx.sound(viewer !== null && newest.pickers.includes(viewer) ? 'lose' : 'flip');
          }
          cardsEl.classList.remove('final');
          const els = pub.reveals.map((r) => card(pub, r, viewer, false));
          if (bodyKey !== `r:${pub.round}`) {
            bodyKey = `r:${pub.round}`;
            scr.setBody(pub.reveals.length ? null : note('Drumroll… who got fooled?', { pulse: true }), cardsEl);
          } else if (pub.reveals.length && cardsEl.previousElementSibling) cardsEl.previousElementSibling.remove();
          for (const el of els) if (el.parentElement !== cardsEl) cardsEl.append(el);
          scr.setFooter();
          return;
        }
        // result: truth first, then the lies; quiet cards for those not animated yet.
        const order = [...pub.reveals].sort((a, b) => Number(b.truth) - Number(a.truth));
        const els = order.map((r) => card(pub, r, viewer, true));
        if (bodyKey !== `s:${pub.round}`) {
          bodyKey = `s:${pub.round}`;
          for (const el of els) el.classList.add('quiet');
          cardsEl.classList.add('final');
          cardsEl.replaceChildren(...els);
          scr.setBody(cardsEl, h('div', { class: 'bff-section', text: 'Scores' }), scoreboard(players, pub.scores, { delta: pub.delta ?? undefined, me: ctx.localSeats.length === 1 ? ctx.localSeats[0] : null }));
        }
        scr.setFooter(me !== null && canAct ? bigButton(final ? 'Final scores' : 'Next round', () => ctx.act({ t: 'next' }), { variant: 'primary' }) : null);
        return;
      }
    }
  }

  let last: { view: BFView; viewer: Seat | null; canAct: boolean } | null = null;
  const rerender = () => last && render(last.view, last.viewer, last.canAct);

  return {
    update(view, viewer, canAct) {
      last = { view, viewer, canAct };
      render(view, viewer, canAct);
    },
    destroy() {
      scr.destroy();
    },
  };
}

const LABEL: Record<BFPub['phase'], string> = { write: 'Write a lie', pick: 'Find the truth', reveal: 'Reveal', result: 'Scores', over: 'Game over' };

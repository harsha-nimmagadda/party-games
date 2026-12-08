/**
 * Punchline Duel UI. Contestants write (persistent TextEntry), everybody votes on duels, authors are revealed with a
 * little drama (pop-in cards, SWEEP stamp, confetti). Seats beyond the first 10 are the audience: they only vote.
 * Handles viewer === null (spectator): read-only views.
 */
import { avatar, bigButton, burstConfetti, injectStyle, note, PartyScreen, promptCard, scoreboard, TextEntry, VoteGrid } from '../../party/kit';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { ANSWER_MAX, MAX_PICKS, type PDAction, type PDPriv, type PDPub, type PDSettings, type PDView } from './engine';
import { PROMPTS, STARTERS } from './prompts';

const CSS = `
.pd .pd-vs { align-self: center; font-family: var(--font-display); font-weight: 900; font-size: 1.1rem; color: var(--accent); background: var(--panel); border: 2px solid var(--accent); border-radius: 999px; padding: 4px 14px; transform: rotate(-6deg); }
.pd .pd-duel { display: flex; flex-direction: column; gap: 10px; }
.pd .pd-card { position: relative; text-align: left; width: 100%; padding: 16px 16px 14px; border-radius: 22px; border: 3px solid var(--border); background: var(--panel); color: var(--text); font: inherit; display: flex; flex-direction: column; gap: 8px; animation: pop-in .3s ease-out both; }
.pd button.pd-card:not(:disabled):hover { border-color: var(--accent); }
.pd button.pd-card:not(:disabled):active { transform: scale(.98); }
.pd .pd-card:disabled { cursor: default; }
.pd .pd-text { font-family: var(--font-display); font-weight: 800; font-size: clamp(1.15rem, 5.4vw, 1.7rem); line-height: 1.2; overflow-wrap: anywhere; }
.pd .pd-text.none { color: var(--dim); font-style: italic; font-weight: 600; }
.pd .pd-card.mine { border-color: var(--cyan); }
.pd .pd-card.picked { border-color: var(--accent); background: rgba(255, 210, 63, .16); box-shadow: 0 0 0 2px var(--accent) inset; }
.pd .pd-card.win { border-color: var(--good); background: rgba(61, 220, 132, .16); animation: pop-in .45s cubic-bezier(.2, 1.4, .4, 1) both; }
.pd .pd-card.lose { opacity: .78; }
.pd .pd-who { display: flex; align-items: center; gap: 8px; font-weight: 800; animation: slide-in .4s ease-out .5s both; }
.pd .pd-score { margin-left: auto; font-weight: 900; font-size: 1.15rem; color: var(--accent); animation: pop-in .4s ease-out .9s both; }
.pd .pd-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--dim); font-weight: 700; font-size: .9rem; }
.pd .pd-voters { display: flex; padding-left: 6px; }
.pd .pd-voters .avatar { margin-left: -6px; border: 2px solid var(--panel-solid); }
.pd .pd-sweep { align-self: center; font-family: var(--font-display); font-weight: 900; font-size: 2rem; letter-spacing: .06em; color: #1b1035; background: var(--accent); border: 4px solid #1b1035; border-radius: 14px; padding: 4px 18px; transform: rotate(-5deg); animation: pd-stamp .5s cubic-bezier(.2, 1.6, .4, 1) .9s both; }
@keyframes pd-stamp { from { transform: rotate(-5deg) scale(3); opacity: 0; } }
.pd .pd-prog { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; }
.pd .pd-chip { display: flex; align-items: center; gap: 6px; padding: 4px 10px 4px 4px; border-radius: 999px; background: var(--panel); border: 1px solid var(--border-soft); font-weight: 700; font-size: .85rem; opacity: .55; }
.pd .pd-chip.done { opacity: 1; border-color: var(--good); }
.pd .pd-row { display: grid; grid-template-columns: 1.6em 1fr auto; gap: 4px 10px; align-items: center; padding: 10px 12px; border-radius: 18px; background: var(--panel); animation: slide-in .4s ease-out both; animation-delay: var(--d, 0ms); }
.pd .pd-row.first { background: rgba(255, 210, 63, .18); box-shadow: inset 0 0 0 2px var(--accent); }
.pd .pd-row .pd-rank { font-weight: 900; color: var(--accent); text-align: center; }
.pd .pd-row .pd-rtext { font-weight: 800; overflow-wrap: anywhere; }
.pd .pd-row .pd-rsub { grid-column: 2 / 4; display: flex; align-items: center; gap: 8px; color: var(--dim); font-weight: 700; font-size: .85rem; }
.pd .pd-row .pd-rpts { font-weight: 900; color: var(--accent); }
.pd .pd-picks { --cols: 1; }
.pd .pd-writebox { display: flex; flex-direction: column; gap: 12px; }
.pd .pd-inspire { text-align: center; }
.pd .pd-aud { text-align: center; color: var(--cyan); font-weight: 800; }
`;

const PHASE: Record<PDPub['phase'], string> = { write: 'Write', vote: 'Vote', reveal: 'Reveal', over: 'Game over' };
type Target = { kind: 'd'; d: number; p: number; idx: number; total: number } | { kind: 'f'; p: number } | null;

export function createUI(ctx: UICtx<PDAction, PDSettings>): GameUI<PDPub, PDPriv> {
  injectStyle('punchline-duel', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'pd' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';

  let target: Target = null;
  const entry = new TextEntry({
    max: ANSWER_MAX,
    placeholder: 'Type something funny…',
    submitText: 'Send',
    onSubmit: (text) => {
      if (!target) return;
      ctx.sound('pen');
      if (target.kind === 'd') ctx.act({ t: 'answer', d: target.d, text });
      else ctx.act({ t: 'fanswer', text });
    },
  });
  let starterIx = Math.floor(Math.random() * STARTERS.length);
  const inspire = h('button', {
    class: 'btn small ghost',
    text: '💡 Inspire me',
    attrs: { type: 'button' },
    on: {
      click: () => {
        starterIx = (starterIx + 1 + Math.floor(Math.random() * 5)) % STARTERS.length;
        entry.input.value = STARTERS[starterIx]!.slice(0, ANSWER_MAX);
        entry.input.dispatchEvent(new Event('input'));
        entry.focus();
      },
    },
  });
  const progress = h('div', { class: 'pd-prog' });
  const writeBox = h('div', { class: 'pd-writebox' }, entry.el, h('div', { class: 'pd-inspire' }, inspire), progress);
  let writeKey = '';
  const finalGrid = new VoteGrid(players, { max: MAX_PICKS, columns: 1, onPick: (ids) => (localPicks = ids) });
  finalGrid.el.classList.add('pd-picks');
  let localPicks: number[] = [];
  let lastPhaseKey = '';
  let lastFx = '';

  const promptText = (id: number | null) => (id === null ? '' : (PROMPTS[id] ?? ''));

  function chips(pub: PDPub): void {
    progress.replaceChildren(
      ...players
        .filter((p) => p.seat < pub.c && !pub.gone[p.seat])
        .map((p) => h('span', { class: `pd-chip${pub.done[p.seat] ? ' done' : ''}` }, avatar(p.name, p.seat, 'sm'), h('span', { text: p.name }), pub.done[p.seat] ? h('span', { text: '✓' }) : null)),
    );
  }

  const ansText = (a: string | null) => h('div', { class: `pd-text${a === null ? ' none' : ''}`, text: a ?? '(no answer)' });

  function render(view: PDView, viewer: Seat | null): void {
    const { pub, priv } = view;
    const key = `${pub.round}:${pub.phase}:${pub.duel}`;
    const fresh = key !== lastPhaseKey;
    lastPhaseKey = key;
    const me = viewer !== null && viewer < pub.n ? viewer : null;
    const contestant = me !== null && me < pub.c;
    const roundLabel = pub.round === 3 ? 'Final round' : `Round ${pub.round} of 2${pub.round === 2 ? ' · double points' : ''}`;
    scr.setHeader(roundLabel, PHASE[pub.phase]);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    if (pub.phase !== 'write') writeKey = '';

    switch (pub.phase) {
      case 'write': {
        chips(pub);
        let t: Target = null;
        if (contestant && priv?.k === 'w') {
          const todo = priv.w.filter((e) => e.x === 0);
          const e = todo[0];
          if (e) t = { kind: 'd', d: e.d, p: e.p, idx: priv.w.length - todo.length + 1, total: priv.w.length };
        } else if (contestant && pub.round === 3 && pub.prompt !== null && !pub.done[me!]) t = { kind: 'f', p: pub.prompt };
        target = t;
        if (t) {
          scr.setPrompt(promptCard(t.kind === 'd' ? `Your prompt ${t.idx} of ${t.total}` : 'Final prompt: everyone answers', promptText(t.p), { sub: t.kind === 'd' ? 'Another player gets this prompt too. Be funnier!' : 'Everybody votes for their 3 favourites.', tone: 'secret' }));
          const k = `w:${pub.round}:${t.kind === 'd' ? t.d : 'f'}`;
          if (k !== writeKey) {
            writeKey = k;
            scr.setBody(writeBox);
            entry.clear();
            setTimeout(() => entry.focus(), 50);
          }
          scr.setFooter();
        } else {
          writeKey = '';
          const audience = me !== null && !contestant;
          scr.setPrompt(
            pub.round === 3 && pub.prompt !== null
              ? promptCard('Final prompt', promptText(pub.prompt), { sub: contestant ? 'Answer sent! Waiting for the others.' : 'The contestants are writing. You will vote!' })
              : promptCard(contestant ? 'All answers in!' : audience ? 'You are in the audience' : 'Spectating', contestant ? 'Waiting for the others…' : 'The contestants are writing…', { sub: contestant ? 'Duels start when everyone is done or time is up.' : 'Get ready to pick the funniest answers.' }),
          );
          scr.setBody(progress);
          scr.setFooter();
        }
        return;
      }

      case 'vote': {
        if (fresh) {
          ctx.sound('turn');
          localPicks = [];
        }
        if (pub.round < 3) {
          const voted = priv?.k === 'v' ? priv.pick : -1;
          const author = priv?.k === 'v' && priv.author;
          const can = me !== null && !author && voted < 0;
          scr.setPrompt(promptCard(`Duel ${pub.duel + 1} of ${pub.duels}`, promptText(pub.prompt), { sub: author ? 'This one is yours. Hold your breath!' : can ? 'Tap the funnier answer.' : voted >= 0 ? 'Vote locked in!' : me === null ? 'Spectating' : '' }));
          const cards = [0, 1].map((side) => {
            const b = h('button', { class: `pd-card${voted === side ? ' picked' : ''}`, attrs: { type: 'button' }, on: { click: () => ((voted < 0) && (ctx.sound('click'), ctx.act({ t: 'vote', side: side as 0 | 1 }))) } }, ansText(pub.answers?.[side] ?? null));
            b.disabled = !can;
            return b;
          });
          scr.setBody(h('div', { class: 'pd-duel' }, cards[0]!, h('span', { class: 'pd-vs', text: 'VS' }), cards[1]!), note(`${pub.voted} of ${pub.need} voted`, { pulse: true }), me !== null && me >= pub.c ? h('p', { class: 'pd-aud', text: 'Audience votes count as a bonus block' }) : null);
          scr.setFooter();
        } else {
          const own = priv?.k === 'f' ? priv.own : -1;
          const locked = priv?.k === 'f' && priv.picks.length > 0;
          const picks = locked ? (priv as { picks: number[] }).picks : localPicks;
          scr.setPrompt(promptCard('Final: pick up to 3 favourites', promptText(pub.prompt), { sub: own >= 0 ? 'Your own answer cannot be picked.' : undefined }));
          finalGrid.update({
            options: (pub.answers ?? []).map((a, i) => ({ id: i, label: a ?? '(no answer)', sub: i === own ? 'yours' : undefined, disabled: i === own })),
            selected: picks,
            disabled: locked || me === null,
          });
          scr.setBody(finalGrid.el, note(`${pub.voted} of ${pub.need} voted`, { pulse: true }));
          scr.setFooter(
            me !== null && !locked
              ? bigButton(localPicks.length ? `Lock in ${localPicks.length} pick${localPicks.length > 1 ? 's' : ''}` : 'Pick your favourites', () => localPicks.length && (ctx.sound('click'), ctx.act({ t: 'fvote', picks: localPicks })), { variant: 'primary', disabled: localPicks.length === 0 })
              : locked ? note('Picks locked in!') : null,
          );
          // Keep the Lock-in label fresh as picks change (the grid updates locally without a view update).
          finalGrid.el.onclick = () => setTimeout(() => render(view, viewer), 0);
        }
        return;
      }

      case 'reveal': {
        const fx = `${pub.round}:${pub.duel}`;
        if (pub.round < 3) {
          const r = pub.res;
          if (!r) return;
          const win = r.pts[0] === r.pts[1] ? -1 : r.pts[0] > r.pts[1] ? 0 : 1;
          scr.setPrompt(promptCard(`Duel ${pub.duel + 1} of ${pub.duels}`, promptText(pub.prompt), { sub: r.forfeit ? 'One side forfeited.' : undefined }));
          const cards = [0, 1].map((side) => {
            const total = r.cv[side]! + r.av[side]!;
            return h(
              'div',
              { class: `pd-card ${win === side ? 'win' : win >= 0 ? 'lose' : ''}`, attrs: { style: `animation-delay:${side * 250}ms` } },
              ansText(pub.answers?.[side] ?? null),
              h('div', { class: 'pd-who' }, avatar(name(r.authors[side]), r.authors[side], 'md'), h('span', { text: name(r.authors[side]) }), h('span', { class: 'pd-score', text: `+${r.pts[side]}` })),
              h('div', { class: 'pd-meta' }, h('span', { text: `${total} vote${total === 1 ? '' : 's'}${r.av[side]! > 0 ? ` (${r.av[side]} audience)` : ''}` }), h('span', { class: 'pd-voters' }, ...r.voters[side]!.slice(0, 10).map((v) => avatar(name(v), v, 'sm')))),
            );
          });
          scr.setBody(h('div', { class: 'pd-duel' }, cards[0]!, h('span', { class: 'pd-vs', text: 'VS' }), cards[1]!), r.sweep ? h('div', { class: 'pd-sweep', text: 'SWEEP!' }) : null, scoreboard(players, pub.scores, { delta: pub.delta, limit: pub.c, me }));
          if (fx !== lastFx) {
            lastFx = fx;
            ctx.sound(r.sweep ? 'win' : 'hit');
            if (me !== null && win >= 0 && r.authors[win as 0 | 1] === me) burstConfetti();
          }
        } else {
          const f = pub.fres;
          if (!f) return;
          scr.setPrompt(promptCard('Final results', promptText(pub.prompt), { sub: 'Everyone is revealed!' }));
          const order = f.author.map((_, i) => i).sort((a, b) => f.pts[b]! - f.pts[a]! || b - a);
          scr.setBody(
            h(
              'div',
              { class: 'pd-duel' },
              ...order.map((i, rank) => {
                const row = h(
                  'div',
                  { class: `pd-row${rank === 0 ? ' first' : ''}` },
                  h('span', { class: 'pd-rank', text: String(rank + 1) }),
                  h('span', { class: 'pd-rtext', text: pub.answers?.[i] ?? '(no answer)' }),
                  h('span', { class: 'pd-rpts', text: `+${f.pts[i]}` }),
                  h('span', { class: 'pd-rsub' }, avatar(name(f.author[i]!), f.author[i]!, 'sm'), h('span', { text: `${name(f.author[i]!)} · ${f.cv[i]! + f.av[i]!} vote${f.cv[i]! + f.av[i]! === 1 ? '' : 's'}` })),
                );
                row.style.setProperty('--d', `${(order.length - rank) * 220}ms`);
                return row;
              }),
            ),
            scoreboard(players, pub.scores, { delta: pub.delta, limit: pub.c, me }),
          );
          if (fx !== lastFx) {
            lastFx = fx;
            ctx.sound('win');
          }
        }
        scr.setFooter(me !== null ? bigButton(pub.round === 3 ? 'Final scores' : 'Next', () => ctx.act({ t: 'next' }), { variant: 'primary' }) : null);
        return;
      }

      case 'over': {
        const top = Math.max(...pub.scores.slice(0, pub.c));
        const winners = players.filter((p) => p.seat < pub.c && pub.scores[p.seat] === top).map((p) => p.name);
        scr.setPrompt(promptCard('Funniest in the room', winners.join(' & '), { sub: `${top} points`, tone: 'good' }));
        scr.setBody(scoreboard(players, pub.scores, { limit: pub.c, me }));
        scr.setFooter();
        if (lastFx !== 'over') {
          lastFx = 'over';
          ctx.sound('win');
          burstConfetti();
        }
        return;
      }
    }
  }

  return {
    update(view, viewer) {
      render(view, viewer);
    },
    destroy() {
      scr.destroy();
    },
  };
}

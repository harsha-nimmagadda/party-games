/**
 * Fill the Blank UI (party kit). Phases:
 *  - submit: players see the prompt and their hand (tap cards, or write on a blank card); the judge watches who is in;
 *  - judge: anonymous shuffled submissions, the judge taps one and crowns it;
 *  - result / over: the winning card is revealed with its author, everyone's cards get their names, scores update.
 * The only persistent widgets are the blank-card text boxes (typing survives updates: the hand view is only rebuilt
 * when the hand or the round changes).
 */
import { avatar, bigButton, burstConfetti, injectStyle, note, PartyScreen, scoreboard } from '../../party/kit';
import { confirmDialog } from '../../ui/dialog';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { ANSWERS } from './answers';
import { TEXT_MAX, type FBAction, type FBPriv, type FBPub, type FBSettings, type FBView, type Played } from './engine';
import { blanksOf, PROMPTS } from './prompts';

const CSS = `
.fb .fb-prompt { background: #150827; color: #fff; border: 3px solid var(--accent); border-radius: 20px; padding: 16px 16px 14px; box-shadow: 0 6px 0 rgba(0,0,0,.35); animation: fb-pop .35s ease-out; }
.fb .fb-prompt-label { font-size: .72rem; letter-spacing: .14em; text-transform: uppercase; font-weight: 900; color: var(--accent); margin-bottom: 6px; }
.fb .fb-prompt-text { font-family: var(--font-display); font-size: clamp(1.15rem, 5.2vw, 1.7rem); font-weight: 900; line-height: 1.25; overflow-wrap: anywhere; }
.fb .fb-blank { display: inline-block; min-width: 3.2em; border-bottom: 3px dashed var(--accent); color: var(--accent); }
.fb .fb-blank.filled { border-bottom: 3px solid var(--cyan); color: var(--cyan); padding: 0 .15em; animation: fb-pop .25s ease-out; }
.fb .fb-prompt-sub { color: var(--dim); font-weight: 700; margin-top: 8px; font-size: .9rem; }
.fb .fb-hand { display: grid; grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); gap: 10px; }
.fb .fb-card { position: relative; display: flex; align-items: center; justify-content: flex-start; text-align: left; min-height: 74px; padding: 12px 12px; border-radius: 14px; border: 3px solid transparent; background: #fffaf0; color: #1b1035; font: inherit; font-weight: 800; font-size: 1rem; line-height: 1.2; box-shadow: 0 4px 0 #b9a98c; cursor: pointer; overflow-wrap: anywhere; transition: transform .12s; animation: fb-deal .35s ease-out backwards; animation-delay: var(--d, 0ms); }
.fb .fb-card:active { transform: translateY(2px); }
.fb .fb-card.on { transform: translateY(-4px); border-color: var(--cyan); box-shadow: 0 8px 0 #7fb7b9, 0 0 0 3px rgba(45,226,230,.35); }
.fb .fb-card.static { cursor: default; }
.fb .fb-card .fb-n { position: absolute; top: -9px; right: -7px; width: 26px; height: 26px; border-radius: 50%; background: var(--cyan); color: #06222a; font-weight: 900; display: grid; place-items: center; font-size: .9rem; box-shadow: 0 2px 0 rgba(0,0,0,.3); }
.fb .fb-card.blank { background: repeating-linear-gradient(135deg, #fff6d6, #fff6d6 10px, #fff0bd 10px, #fff0bd 20px); flex-direction: column; align-items: stretch; gap: 6px; }
.fb .fb-card.blank .fb-tag { font-size: .7rem; letter-spacing: .1em; text-transform: uppercase; font-weight: 900; color: #8a5a00; }
.fb .fb-blank-input { width: 100%; box-sizing: border-box; border: 0; border-bottom: 2px solid #1b1035; background: transparent; color: #1b1035; font: inherit; font-weight: 800; font-size: 1rem; padding: 4px 0; min-height: 34px; }
.fb .fb-blank-input:focus { outline: none; border-bottom-color: #d4351c; }
.fb .fb-subs { display: flex; flex-direction: column; gap: 12px; }
.fb .fb-sub { display: flex; flex-direction: column; gap: 6px; width: 100%; padding: 12px 14px; border-radius: 16px; border: 3px solid transparent; background: #fffaf0; color: #1b1035; font: inherit; text-align: left; box-shadow: 0 4px 0 #b9a98c; animation: fb-deal .4s ease-out backwards; animation-delay: var(--d, 0ms); }
button.fb-sub { cursor: pointer; }
.fb .fb-sub.on { border-color: var(--cyan); transform: translateY(-3px); box-shadow: 0 8px 0 #7fb7b9; }
.fb .fb-sub.win { border-color: var(--accent); background: #fff3b8; box-shadow: 0 0 0 4px rgba(255,210,63,.5), 0 6px 0 #c79a00; animation: fb-win .8s ease-out backwards; animation-delay: var(--d, 0ms); }
.fb .fb-sub-line { font-weight: 800; font-size: 1.05rem; line-height: 1.25; overflow-wrap: anywhere; }
.fb .fb-sub-line .fb-i { display: inline-block; width: 1.4em; color: #8a5a00; font-weight: 900; }
.fb .fb-sub-by { display: flex; align-items: center; gap: 8px; font-weight: 800; font-size: .85rem; color: #4b3a78; animation: fb-pop .35s ease-out backwards; animation-delay: calc(var(--d, 0ms) + 250ms); }
.fb .fb-who { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
.fb .fb-chip { display: flex; align-items: center; gap: 6px; padding: 5px 10px 5px 5px; border-radius: 999px; background: var(--panel); border: 1px solid var(--border-soft); font-weight: 700; font-size: .9rem; }
.fb .fb-chip.done { border-color: var(--good); }
.fb .fb-chip.judge { border-color: var(--accent); }
.fb .fb-banner { text-align: center; padding: 12px; border-radius: 18px; background: var(--panel); border: 2px solid var(--accent); animation: fb-pop .45s ease-out; }
.fb .fb-banner b { font-family: var(--font-display); font-size: 1.35rem; display: block; color: var(--accent); }
.fb .fb-banner .av { display: inline-block; }
.fb .fb-links { display: flex; gap: 8px; }
.fb .fb-links .btn { flex: 1; }
@keyframes fb-pop { from { transform: scale(.92); opacity: 0; } to { transform: scale(1); opacity: 1; } }
@keyframes fb-deal { from { transform: translateY(14px) rotate(-3deg); opacity: 0; } to { transform: none; opacity: 1; } }
@keyframes fb-win { 0% { transform: scale(.94); } 55% { transform: scale(1.04); } 100% { transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { .fb * { animation: none !important; } }
`;

type Sel = { k: 'h'; id: number } | { k: 'b'; slot: number };

const cardText = (c: Played): string => (typeof c === 'number' ? (ANSWERS[c] ?? '?') : c);

/** Prompt text with the blanks replaced by answers (null = still empty). */
function promptEl(prompt: number, fills: (string | null)[], label: string, sub?: string): HTMLElement {
  const parts = (PROMPTS[prompt] ?? '').split('___');
  const kids: (Node | string)[] = [];
  parts.forEach((t, i) => {
    kids.push(t);
    if (i < parts.length - 1) {
      const f = fills[i] ?? null;
      kids.push(h('span', { class: `fb-blank${f ? ' filled' : ''}`, text: f ?? '     ' }));
    }
  });
  return h('div', { class: 'fb-prompt' }, h('div', { class: 'fb-prompt-label', text: label }), h('div', { class: 'fb-prompt-text' }, ...kids), sub ? h('div', { class: 'fb-prompt-sub', text: sub }) : null);
}

export function createUI(ctx: UICtx<FBAction, FBSettings>): GameUI<FBPub, FBPriv> {
  injectStyle('fill-the-blank', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'fb' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';

  // Persistent blank-card inputs (typing survives updates).
  const inputs = [0, 1].map((i) =>
    h('input', { class: 'fb-blank-input', attrs: { type: 'text', maxlength: String(TEXT_MAX), placeholder: 'Write something funny…', autocomplete: 'off', spellcheck: 'true', 'aria-label': `Blank card ${i + 1}` } }),
  );
  const blankCards = inputs.map((inp, slot) => {
    const card = h('div', { class: 'fb-card blank', on: { click: () => inp.focus() } }, h('span', { class: 'fb-tag', text: '✏️ Blank card' }), inp);
    inp.addEventListener('input', () => {
      const has = inp.value.trim().length > 0;
      const at = sel.findIndex((x) => x.k === 'b' && x.slot === slot);
      if (has && at < 0) toggle({ k: 'b', slot }, true);
      else if (!has && at >= 0) sel.splice(at, 1);
      syncSel();
    });
    return card;
  });

  let sel: Sel[] = [];
  let need = 1;
  let curPrompt = 0;
  let playBtn: HTMLButtonElement | null = null;
  let handEls: { id: number; el: HTMLElement }[] = [];
  let handKey = '';
  let pickIdx: number | null = null;
  let lastPhaseKey = '';
  let fxKey = '';
  let last: { view: FBView; viewer: Seat | null; canAct: boolean } | null = null;

  const selKey = (a: Sel) => (a.k === 'h' ? `h${a.id}` : `b${a.slot}`);

  function toggle(c: Sel, forceOn = false): void {
    const at = sel.findIndex((x) => selKey(x) === selKey(c));
    if (at >= 0) {
      if (forceOn) return;
      sel.splice(at, 1);
    } else {
      if (sel.length >= need) {
        if (need === 1) sel = [];
        else sel.shift();
      }
      sel.push(c);
    }
  }

  function selTexts(): (string | null)[] {
    const out: (string | null)[] = [];
    for (const c of sel) {
      if (c.k === 'h') out.push(ANSWERS[c.id] ?? null);
      else out.push(inputs[c.slot]!.value.trim() || null);
    }
    return out;
  }

  function syncSel(): void {
    for (const { id, el } of handEls) setOn(el, sel.findIndex((x) => x.k === 'h' && x.id === id));
    blankCards.forEach((el, slot) => setOn(el, sel.findIndex((x) => x.k === 'b' && x.slot === slot)));
    const ready = sel.length === need && selTexts().every(Boolean);
    if (playBtn) {
      playBtn.disabled = !ready;
      const main = playBtn.querySelector('.big-main');
      if (main) main.textContent = need === 1 ? 'Play this card' : sel.length === need ? 'Play these cards' : `Pick ${need - sel.length} more card${need - sel.length === 1 ? '' : 's'}`;
    }
    const pEl = scr.el.querySelector('.fb-prompt');
    if (pEl && last?.view.pub.phase === 'submit') {
      const fresh = promptEl(curPrompt, selTexts(), `${name(last.view.pub.judge)} is judging`, need === 2 ? 'Two blanks: the first card you pick fills the first blank.' : undefined);
      pEl.replaceWith(fresh);
    }
  }

  function setOn(el: HTMLElement, order: number): void {
    el.classList.toggle('on', order >= 0);
    el.querySelector('.fb-n')?.remove();
    if (order >= 0 && need === 2) el.append(h('span', { class: 'fb-n', text: String(order + 1) }));
  }

  function whoChips(pub: FBPub): HTMLElement {
    return h(
      'div',
      { class: 'fb-who' },
      ...players
        .filter((p) => !pub.gone[p.seat])
        .map((p) => {
          const isJ = p.seat === pub.judge;
          return h('div', { class: `fb-chip${pub.submitted[p.seat] ? ' done' : ''}${isJ ? ' judge' : ''}` }, avatar(p.name, p.seat, 'sm'), h('span', { text: p.name }), isJ ? h('span', { text: '⚖️' }) : pub.submitted[p.seat] ? h('span', { text: '✓' }) : h('span', { text: '…' }));
        }),
    );
  }

  /** The answer lines of one submission, as a white card body. */
  function lines(cards: Played[]): HTMLElement[] {
    return cards.map((c, i) => h('div', { class: 'fb-sub-line' }, cards.length > 1 ? h('span', { class: 'fb-i', text: `${i + 1}.` }) : null, cardText(c)));
  }

  function render(view: FBView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = view;
    const phaseKey = `${pub.round}:${pub.phase}`;
    if (phaseKey !== lastPhaseKey) {
      lastPhaseKey = phaseKey;
      pickIdx = null;
    }
    curPrompt = pub.prompt;
    need = blanksOf(pub.prompt);
    const judgeName = name(pub.judge);
    const amJudge = viewer === pub.judge;
    scr.setHeader(`Round ${pub.round} · first to ${pub.target}`, PHASE[pub.phase]);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);

    if (pub.phase === 'submit') {
      const waiting = pub.n - pub.gone.filter(Boolean).length - 1 - pub.submitted.filter((v, i) => v && i !== pub.judge && !pub.gone[i]).length;
      if (viewer !== null && !amJudge && !pub.gone[viewer] && !pub.submitted[viewer] && priv) {
        // Hand view: rebuilt only when the hand / round changes, so typing survives.
        const key = `${pub.round}|${priv.hand.join(',')}|${pub.traded[viewer]}`;
        if (key === handKey && scr.body.querySelector('.fb-hand')) {
          const nn = scr.body.querySelector('.fb-wait');
          if (nn) nn.textContent = waiting > 0 ? `Waiting on ${waiting} more player${waiting === 1 ? '' : 's'}` : '';
          return;
        }
        const newRound = !handKey.startsWith(`${pub.round}|`);
        handKey = key;
        if (newRound) {
          sel = [];
          for (const inp of inputs) inp.value = '';
        } else sel = sel.filter((c) => c.k === 'b');
        ctx.sound('deal');
        handEls = priv.hand.map((id, i) => {
          const el = h('button', { class: 'fb-card', text: ANSWERS[id] ?? '?', attrs: { type: 'button' }, on: { click: () => (toggle({ k: 'h', id }), syncSel()) } });
          el.style.setProperty('--d', `${i * 45}ms`);
          return { id, el };
        });
        const blanksShown = blankCards.slice(0, pub.blanks);
        playBtn = bigButton('Play this card', () => {
          const cards: Played[] = sel.map((c) => (c.k === 'h' ? c.id : inputs[c.slot]!.value.trim()));
          if (playBtn) playBtn.disabled = true;
          ctx.sound('claim');
          ctx.act({ t: 'play', cards });
        }, { variant: 'primary' });
        scr.setPrompt(promptEl(pub.prompt, [], `${judgeName} is judging`));
        scr.setBody(
          note(need === 1 ? 'Pick the funniest answer from your hand' : 'Pick two cards, in order', {}),
          h('div', { class: 'fb-hand' }, ...handEls.map((x) => x.el), ...blanksShown),
          h('p', { class: 'pk-note fb-wait', text: waiting > 0 ? `Waiting on ${waiting} more player${waiting === 1 ? '' : 's'}` : '' }),
        );
        scr.setFooter(
          playBtn,
          pub.traded[viewer]
            ? null
            : bigButton('Trade in my hand', () => void confirmDialog({ title: 'Trade in your hand?', text: 'Throw away all your cards and draw seven new ones. You can only do this once per game.', ok: 'Trade in', cancel: 'Keep' }).then((y) => y && ctx.act({ t: 'trade' })), { variant: 'ghost', sub: 'Once per game' }),
        );
        syncSel();
        return;
      }
      handKey = '';
      // Judge, spectator, or already submitted: read-only.
      const mine = viewer !== null && priv?.mine ? priv.mine.map((c) => (c >= 0 ? (ANSWERS[c] ?? null) : '✏️ your own card')) : null;
      scr.setPrompt(promptEl(pub.prompt, mine ?? [], amJudge ? 'You are the judge' : `${judgeName} is judging`, amJudge ? 'Relax while everyone picks their funniest card.' : undefined));
      scr.setBody(
        note(amJudge ? `Waiting for answers… ${waiting} to go` : mine ? `Your card is in. Waiting on ${waiting} more…` : `Waiting on ${waiting} more player${waiting === 1 ? '' : 's'}…`, { pulse: true }),
        whoChips(pub),
      );
      scr.setFooter();
      return;
    }

    handKey = '';

    if (pub.phase === 'judge') {
      const subs = pub.subs ?? [];
      scr.setPrompt(promptEl(pub.prompt, [], amJudge ? 'Your call, judge' : `${judgeName} is choosing`, amJudge ? 'Tap the funniest answer, then crown it.' : 'Anonymous answers. Authors are revealed after the pick.'));
      const els = subs.map((cards, i) => {
        const inner = lines(cards);
        const cls = `fb-sub${pickIdx === i ? ' on' : ''}`;
        const el = amJudge && canAct ? h('button', { class: cls, attrs: { type: 'button' }, on: { click: () => ((pickIdx = i), ctx.sound('click'), rerender()) } }, ...inner) : h('div', { class: cls }, ...inner);
        el.style.setProperty('--d', `${Math.min(i, 12) * 70}ms`);
        return el;
      });
      if (fxKey !== `j${pub.round}`) {
        fxKey = `j${pub.round}`;
        ctx.sound('flip');
      } else for (const e of els) e.style.animation = 'none';
      scr.setBody(h('div', { class: 'fb-subs' }, ...els));
      scr.setFooter(amJudge && canAct ? bigButton(pickIdx === null ? 'Tap an answer first' : 'Crown this answer 👑', () => pickIdx !== null && (ctx.sound('win'), ctx.act({ t: 'pick', index: pickIdx })), { variant: 'primary', disabled: pickIdx === null }) : note(`${judgeName} is reading ${subs.length} answer${subs.length === 1 ? '' : 's'}…`, { pulse: true }));
      return;
    }

    // result / over
    const r = pub.result;
    const subs = pub.subs ?? [];
    const win = r && r.index !== null ? subs[r.index] : undefined;
    const over = pub.phase === 'over';
    scr.setPrompt(promptEl(pub.prompt, win ? win.map(cardText) : [], over ? 'Game over' : r?.winner !== null && r ? 'Winning answer' : 'Round skipped'));
    const kids: (Node | null)[] = [];
    if (r && r.winner !== null) {
      kids.push(h('div', { class: 'fb-banner' }, avatar(name(r.winner), r.winner, 'lg'), h('b', { text: `${name(r.winner)} takes the round! +1` })));
    } else if (r) {
      kids.push(note(r.reason === 'noSubs' ? 'Nobody played a card. On to the next round.' : r.reason === 'judgeLeft' ? 'The judge left, so the round is skipped.' : 'The judge ran out of time, so the round is skipped.'));
    }
    if (pub.authors) {
      kids.push(
        h(
          'div',
          { class: 'fb-subs' },
          ...subs.map((cards, i) => {
            const a = pub.authors![i]!;
            const el = h('div', { class: `fb-sub${r?.index === i ? ' win' : ''}` }, ...lines(cards), h('div', { class: 'fb-sub-by' }, avatar(name(a), a, 'sm'), h('span', { text: name(a) })));
            el.style.setProperty('--d', `${Math.min(i, 12) * 90}ms`);
            return el;
          }),
        ),
      );
    }
    const delta = pub.scores.map((_, i) => (r?.winner === i ? 1 : 0));
    kids.push(scoreboard(players, pub.scores, { delta, me: viewer }));
    scr.setBody(...kids);
    scr.setFooter(!over && viewer !== null && canAct ? bigButton('Next round', () => ctx.act({ t: 'next' }), { variant: 'primary' }) : over ? null : note('Next round starts soon…', { pulse: true }));
    const fx = `r${pub.round}:${pub.phase}`;
    if (fx !== fxKey) {
      fxKey = fx;
      if (r?.winner === viewer && viewer !== null) {
        ctx.sound('win');
        burstConfetti();
      } else if (over) {
        ctx.sound('win');
        burstConfetti();
      } else ctx.sound(r?.winner !== null ? 'chips' : 'miss');
    }
  }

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

const PHASE: Record<FBPub['phase'], string> = { submit: 'Play a card', judge: 'Judging', result: 'Winner', over: 'Game over' };

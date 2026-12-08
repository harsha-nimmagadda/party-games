/**
 * One Clue UI. Own phone per player:
 *  - clue givers see the secret word (tap-to-reveal card), write one word, then review all clues together;
 *  - the guesser sees nothing until the guess phase, then only the surviving clues.
 * Text boxes are created once and kept across updates; the body is only rebuilt when its "key" changes.
 */
import { avatar, bigButton, burstConfetti, injectStyle, note, PartyScreen, promptCard, revealList, scoreboard, SecretCard, TextEntry, type RevealRow } from '../../party/kit';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { MAX_CLUE, MAX_GUESS, R_DUP, R_MANUAL, R_MULTI, R_OK, R_SECRET, rating, tooClose, type ClueRow, type OCAction, type OCPriv, type OCPub, type OCSettings, type OCView } from './engine';

const CSS = `
.oc .oc-pips { display: flex; flex-wrap: wrap; gap: 5px; justify-content: center; padding: 2px 8px 6px; flex: none; }
.oc .oc-pip { width: 18px; height: 18px; border-radius: 6px; border: 2px solid var(--border); background: transparent; display: grid; place-items: center; font-size: .6rem; font-weight: 900; color: #1b1035; }
.oc .oc-pip.w { background: var(--good); border-color: var(--good); }
.oc .oc-pip.l { background: var(--danger); border-color: var(--danger); }
.oc .oc-pip.b { background: rgba(255, 94, 122, .25); border-color: var(--danger); color: var(--danger); }
.oc .oc-pip.p { background: var(--dim); border-color: var(--dim); }
.oc .oc-pip.c { border-color: var(--accent); background: rgba(255, 210, 63, .25); animation: pulse 1.4s ease-in-out infinite; }
.oc .oc-word { font-family: var(--font-display); font-size: clamp(1.7rem, 8vw, 2.7rem); font-weight: 900; line-height: 1.1; overflow-wrap: anywhere; text-transform: uppercase; letter-spacing: .02em; }
.oc .oc-wordlabel { font-size: .78rem; text-transform: uppercase; letter-spacing: .12em; font-weight: 900; color: var(--accent); margin-bottom: 4px; }
.oc .oc-chips { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
.oc .oc-chip { display: flex; align-items: center; gap: 6px; padding: 6px 12px 6px 6px; border-radius: 999px; background: var(--panel); border: 2px solid var(--border-soft); font-weight: 700; }
.oc .oc-chip.done { border-color: var(--good); }
.oc .oc-chip.wait { opacity: .6; }
.oc .oc-chip .oc-tick { color: var(--good); font-weight: 900; }
.oc .oc-hint { min-height: 1.3em; margin: 6px 4px 0; text-align: center; font-weight: 700; color: var(--dim); font-size: .92rem; }
.oc .oc-hint.bad { color: var(--danger); }
.oc .oc-locked { text-align: center; padding: 14px; border-radius: 20px; background: rgba(61, 220, 132, .12); border: 2px solid var(--good); }
.oc .oc-locked b { display: block; font-family: var(--font-display); font-size: 1.6rem; margin-top: 4px; overflow-wrap: anywhere; }
.oc .oc-rows { display: flex; flex-direction: column; gap: 8px; }
.oc .oc-row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 56px; padding: 8px 12px 8px 8px; border-radius: 20px; border: 2px solid var(--border-soft); background: var(--panel); color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.oc .oc-row[disabled] { cursor: default; }
.oc .oc-row .oc-t { flex: 1; font-weight: 900; font-size: 1.15rem; overflow-wrap: anywhere; }
.oc .oc-row .oc-r { font-size: .72rem; font-weight: 900; text-transform: uppercase; letter-spacing: .08em; color: var(--dim); }
.oc .oc-row.keep { border-color: var(--good); }
.oc .oc-row.out { opacity: .6; border-style: dashed; }
.oc .oc-row.out .oc-t { text-decoration: line-through; text-decoration-thickness: 3px; text-decoration-color: var(--danger); }
.oc .oc-row.out .oc-r { color: var(--danger); }
.oc .oc-row.mine { box-shadow: inset 0 0 0 2px var(--cyan); }
.oc .oc-cluewall { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; padding: 6px 0; }
.oc .oc-clue { padding: 12px 20px; border-radius: 18px; font-family: var(--font-display); font-weight: 900; font-size: clamp(1.3rem, 6vw, 2rem); color: #1b1035; background: var(--c, var(--accent)); box-shadow: 0 4px 0 rgba(0,0,0,.35); transform: rotate(var(--rot, 0deg)); animation: oc-pop .45s cubic-bezier(.2, 1.4, .4, 1) both; animation-delay: var(--d, 0ms); overflow-wrap: anywhere; }
@keyframes oc-pop { from { transform: scale(.2) rotate(var(--rot, 0deg)); opacity: 0; } to { transform: scale(1) rotate(var(--rot, 0deg)); opacity: 1; } }
.oc .oc-big { font-family: var(--font-display); font-size: 3.2rem; font-weight: 900; line-height: 1; }
.oc .oc-hist { margin-top: 4px; }
.oc .oc-sub { margin: 14px 0 6px; text-align: center; color: var(--dim); font-size: .75rem; font-weight: 800; text-transform: uppercase; letter-spacing: .1em; }
`;

const COLORS = ['#ffd23f', '#2de2e6', '#ff4fa3', '#3ddc84', '#ff9a3c', '#a98bff'];
const REASON: Record<number, string> = { [R_OK]: 'counts', [R_DUP]: 'duplicate', [R_SECRET]: 'too close', [R_MULTI]: 'not one word', [R_MANUAL]: 'cancelled' };
const PHASE_LABEL: Record<OCPub['phase'], string> = { clue: 'Write a clue', check: 'Check clues', guess: 'Guess!', reveal: 'Reveal', over: 'Final score' };
const HIST_MARK = { w: '✓ got it', l: '✗ missed', p: '⏭ passed', b: '🗑 discarded' } as const;

export function createUI(ctx: UICtx<OCAction, OCSettings>): GameUI<OCPub, OCPriv> {
  injectStyle('one-clue', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'oc' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const pips = h('div', { class: 'oc-pips' });
  scr.el.insertBefore(pips, scr.el.children[1] ?? null);
  const name = (s: Seat) => ctx.players[s]?.name ?? '?';

  const secret = new SecretCard('Tap to see the secret word');
  const hint = h('p', { class: 'oc-hint' });
  let curWord = '';
  const clueEntry = new TextEntry({
    max: MAX_CLUE,
    placeholder: 'One word',
    submitText: 'Lock in',
    clearOnSubmit: false,
    onSubmit: (t) => {
      const bad = clueProblem(t);
      if (bad) {
        setHint(bad, true);
        ctx.sound('error');
        return;
      }
      ctx.sound('pen');
      ctx.act({ t: 'clue', text: t });
    },
  });
  const guessEntry = new TextEntry({
    max: MAX_GUESS,
    placeholder: 'Your guess',
    submitText: 'Guess',
    autocomplete: true,
    onSubmit: (t) => ctx.act({ t: 'guess', text: t }),
  });
  const chips = h('div', { class: 'oc-chips' });

  function clueProblem(t: string): string | null {
    if (/\s/.test(t.trim())) return 'One word only, no spaces!';
    if (curWord && tooClose(t, curWord)) return 'Too close to the secret word.';
    return null;
  }
  function setHint(text: string, bad = false) {
    hint.textContent = text;
    hint.classList.toggle('bad', bad);
  }
  clueEntry.input.addEventListener('input', () => {
    const v = clueEntry.value;
    const bad = v ? clueProblem(v) : null;
    setHint(bad ?? (v ? '' : 'One word. Different from the others, so it does not cancel!'), !!bad);
  });

  let bodyKey = '';
  let cardKey = '';
  let phaseKey = '';

  function setBodyKeyed(key: string, build: () => HTMLElement[]): boolean {
    if (key === bodyKey) return false;
    bodyKey = key;
    scr.setBody(...build());
    return true;
  }

  function renderPips(pub: OCPub) {
    const cells: HTMLElement[] = [];
    for (let j = 0; j < pub.cards; j++) {
      const r = pub.history[j]?.r;
      const cur = !r && j === pub.history.length && pub.phase !== 'reveal' && pub.phase !== 'over';
      cells.push(h('span', { class: `oc-pip ${r ?? (cur ? 'c' : '')}`, text: r === 'b' ? '×' : '' }));
    }
    pips.replaceChildren(...cells);
  }

  function statusChips(pub: OCPub, mode: 'clue' | 'check'): HTMLElement {
    const els: HTMLElement[] = [];
    for (let s = 0; s < pub.n; s++) {
      if (s === pub.guesser || pub.gone[s]) continue;
      const done = mode === 'clue' ? pub.submitted[s] : pub.ok[s];
      els.push(h('span', { class: `oc-chip ${done ? 'done' : 'wait'}` }, avatar(name(s), s, 'sm'), h('span', { text: name(s) }), done ? h('span', { class: 'oc-tick', text: '✓' }) : null));
    }
    chips.replaceChildren(...els);
    return chips;
  }

  function wordCard(priv: Extract<OCPriv, { role: 'giver' }>): HTMLElement {
    secret.set(h('div', {}, h('div', { class: 'oc-wordlabel', text: 'Secret word' }), h('div', { class: 'oc-word', text: priv.word })));
    return secret.el;
  }

  function rowList(rows: ClueRow[], opts: { onTap?: (r: ClueRow) => void; viewer: Seat | null }): HTMLElement {
    return h(
      'div',
      { class: 'oc-rows' },
      ...rows.map((r) => {
        const out = r.r !== R_OK;
        const tappable = !!opts.onTap && (r.r === R_OK || r.r === R_MANUAL);
        const b = h(
          'button',
          { class: `oc-row ${out ? 'out' : 'keep'}${r.s === opts.viewer ? ' mine' : ''}`, attrs: { type: 'button' }, on: { click: () => opts.onTap?.(r) } },
          avatar(name(r.s), r.s, 'sm'),
          h('span', { class: 'oc-t', text: r.t }),
          h('span', { class: 'oc-r', text: tappable && r.r === R_OK ? 'tap to cancel' : tappable ? 'tap to restore' : REASON[r.r] ?? '' }),
        );
        b.disabled = !tappable;
        return b;
      }),
    );
  }

  function clueWall(texts: string[]): HTMLElement {
    return h(
      'div',
      { class: 'oc-cluewall' },
      ...texts.map((t, i) => {
        const el = h('span', { class: 'oc-clue', text: t });
        el.style.setProperty('--c', COLORS[i % COLORS.length]!);
        el.style.setProperty('--rot', `${((i * 7) % 9) - 4}deg`);
        el.style.setProperty('--d', `${i * 120}ms`);
        return el;
      }),
    );
  }

  function render(view: OCView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = view;
    const giver = priv?.role === 'giver' ? priv : null;
    const amGuesser = viewer !== null && viewer === pub.guesser;
    const gName = name(pub.guesser);

    // New card: hide the word again, reset inputs.
    const ck = `${pub.pos}:${pub.history.length}`;
    if (pub.phase === 'clue' && ck !== cardKey) {
      cardKey = ck;
      secret.toggle(false);
      clueEntry.clear();
      guessEntry.clear();
      setHint('One word. Different from the others, so it does not cancel!');
    }
    curWord = giver?.word ?? '';

    // Phase change: sounds and confetti.
    const pk = `${pub.pos}:${pub.phase}`;
    if (pk !== phaseKey) {
      phaseKey = pk;
      if (pub.phase === 'check') ctx.sound('flip');
      else if (pub.phase === 'guess') ctx.sound(amGuesser ? 'turn' : 'flip');
      else if (pub.phase === 'reveal' && pub.reveal) {
        ctx.sound(pub.reveal.res === 'w' ? 'win' : pub.reveal.res === 'l' ? 'lose' : 'click');
        if (pub.reveal.res === 'w') burstConfetti();
      } else if (pub.phase === 'over') {
        const good = pub.won * 2 >= pub.cards;
        ctx.sound(good ? 'win' : 'lose');
        if (good) burstConfetti();
      }
    }

    renderPips(pub);
    scr.setHeader(pub.phase === 'over' ? 'Match over' : `Card ${Math.min(pub.pos + 1, pub.cards)} of ${pub.cards}`, PHASE_LABEL[pub.phase]);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);

    switch (pub.phase) {
      case 'clue': {
        if (amGuesser) {
          scr.setPrompt(promptCard('You are the guesser', 'Look away!', { sub: `Everyone else is writing a one-word clue. ${pub.won} of ${pub.cards} cards won so far.`, tone: 'team' }));
          setBodyKeyed(`g-clue:${ck}`, () => [note('Waiting for clues…', { pulse: true }), chips]);
          statusChips(pub, 'clue');
          scr.setFooter();
          return;
        }
        if (!giver) {
          scr.setPrompt(promptCard('Spectating', `${gName} is guessing`, { sub: 'Clue givers are writing one word each.' }));
          setBodyKeyed(`s-clue:${ck}`, () => [chips]);
          statusChips(pub, 'clue');
          scr.setFooter();
          return;
        }
        scr.setPrompt(promptCard('', `Get ${gName} to say it`, { sub: 'Tap the card to peek at the word. Write ONE word that your teammates will not think of.', tone: 'secret' }), wordCard(giver));
        setBodyKeyed(`clue:${ck}:${giver.mine ?? ''}`, () =>
          giver.mine
            ? [h('div', { class: 'oc-locked' }, 'Your clue is locked in', h('b', { text: giver.mine })), note('Waiting for the others…', { pulse: true }), chips]
            : [clueEntry.el, hint, chips],
        );
        statusChips(pub, 'clue');
        scr.setFooter();
        return;
      }

      case 'check': {
        if (amGuesser || !giver) {
          scr.setPrompt(promptCard(amGuesser ? 'You are the guesser' : 'Spectating', 'Clues are being checked', { sub: 'Duplicates and rule-breakers get cancelled. You only see what survives.', tone: 'team' }));
          setBodyKeyed(`g-check:${ck}:${pub.ok.filter(Boolean).length}`, () => [note(`${pub.ok.filter(Boolean).length} of ${pub.need} needed say "looks good"`, { pulse: true }), chips]);
          statusChips(pub, 'check');
          scr.setFooter();
          return;
        }
        scr.setPrompt(promptCard('Check the clues', 'Cancel look-alikes', { sub: 'Same word family, a translation, a near-duplicate? Tap it to cancel. Then press "Looks good".', tone: 'secret' }), wordCard(giver));
        scr.setBody(rowList(giver.rows, { viewer, onTap: giver.ok ? undefined : (r) => ctx.act({ t: 'cancel', seat: r.s }) }));
        bodyKey = '';
        const have = pub.ok.filter(Boolean).length;
        scr.setFooter(giver.ok ? note(`${have} of ${pub.need} needed`, { pulse: true }) : bigButton('Looks good', () => ctx.act({ t: 'ok' }), { variant: 'good', sub: `${have} of ${pub.need} needed` }));
        return;
      }

      case 'guess': {
        if (amGuesser) {
          const clues = priv?.role === 'guesser' ? priv.clues : [];
          scr.setPrompt(promptCard('Your turn', clues.length ? 'Guess the secret word' : 'All clues were cancelled!', { sub: clues.length ? `${clues.length} clue${clues.length === 1 ? '' : 's'} survived. A wrong guess loses two cards, a pass loses one.` : 'Guess blind or pass.', tone: 'good' }));
          const fresh = setBodyKeyed(`guess:${ck}:${clues.join('|')}`, () => [clueWall(clues), guessEntry.el]);
          scr.setFooter(canAct ? bigButton('Pass', () => ctx.act({ t: 'pass' }), { variant: 'ghost', sub: 'lose this card only' }) : null);
          if (canAct && fresh) guessEntry.focus();
          return;
        }
        if (giver) {
          scr.setPrompt(promptCard('', `${gName} is guessing`, { sub: 'Fingers crossed!', tone: 'secret' }), wordCard(giver));
          scr.setBody(rowList(giver.rows, { viewer }));
          bodyKey = '';
        } else {
          scr.setPrompt(promptCard('', `${gName} is guessing`, { sub: `${pub.survivors ?? 0} clue${pub.survivors === 1 ? '' : 's'} survived the check.`, tone: 'team' }));
          scr.setBody(note('Waiting for the guess…', { pulse: true }));
          bodyKey = '';
        }
        scr.setFooter();
        return;
      }

      case 'reveal': {
        const r = pub.reveal;
        if (!r) return;
        const tone = r.res === 'w' ? 'good' : 'bad';
        const label = r.res === 'w' ? 'Got it!' : r.res === 'p' ? 'Passed' : 'Missed!';
        const sub =
          r.res === 'w' ? `${name(r.guesser)} guessed "${r.guess}"` : r.res === 'p' ? `${name(r.guesser)} passed. This card is lost.` : `${name(r.guesser)} said "${r.guess}". This card is lost${r.burned ? ', and so is the next one' : ''}.`;
        scr.setPrompt(promptCard(label, r.word.toUpperCase(), { sub, tone }));
        const rows: RevealRow[] = r.clues.map((c) => ({ label: c.t, value: REASON[c.r] ?? '', seat: c.s, highlight: c.r === R_OK }));
        scr.setBody(r.clues.length ? revealList(ctx.players, rows) : note('Nobody wrote a clue.'), r.burned ? note('The next card was discarded too.') : null);
        bodyKey = '';
        const lastCard = pub.pos >= pub.cards;
        scr.setFooter(viewer !== null && canAct ? bigButton(lastCard ? 'Final score' : 'Next card', () => ctx.act({ t: 'next' }), { variant: 'primary' }) : null);
        return;
      }

      case 'over': {
        const good = pub.won * 2 >= pub.cards;
        scr.setPrompt(promptCard(pub.aborted ? 'Not enough players left' : 'Final score', `${pub.won} of ${pub.cards}`, { sub: rating(pub.won, pub.cards), tone: good ? 'good' : 'bad' }));
        const rows: RevealRow[] = pub.history.map((x) => ({ label: x.w, value: x.g && x.r !== 'w' ? `${HIST_MARK[x.r]} · "${x.g}"` : HIST_MARK[x.r], highlight: x.r === 'w' }));
        scr.setBody(h('div', { class: 'oc-sub', text: 'Your deck' }), rows.length ? revealList(ctx.players, rows, { stepMs: 60 }) : null, h('div', { class: 'oc-sub', text: 'Right guesses by guesser' }), scoreboard(ctx.players, pub.scores, { me: ctx.localSeats.length === 1 ? ctx.localSeats[0] : null }));
        bodyKey = '';
        scr.setFooter();
        return;
      }
    }
  }

  return {
    update(view, viewer, canAct) {
      render(view, viewer, canAct);
    },
    destroy() {
      scr.destroy();
    },
  };
}

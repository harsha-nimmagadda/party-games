/**
 * Fill the Blank UI. Screens, each built once per round and then patched (so scroll, typing and motion survive updates):
 *  - desk: tomorrow's headline with my cuttings in it, always in view, above the swipeable pile of cuttings;
 *  - newsroom: judge, spectators and everybody who has sent: who is still choosing;
 *  - reading: one front page at full size, the same for everybody, turned by the judge; or, when the others decide, by me;
 *  - printed: the presses roll, the winning page spins in, then its author and what the others sent.
 */
import { avatar, PartyScreen } from '../../party/kit';
import { confirmDialog } from '../../ui/dialog';
import { h, type Child } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { mark } from './art';
import { Editor } from './editor';
import { judgeAfter, type FBAction, type FBPriv, type FBPub, type FBSettings, type FBView, type Played } from './engine';
import { Hand, sameCut, type Cut } from './hand';
import { tooStrong } from './language';
import { cardText, frontPage } from './page';
import { blanksOf } from './prompts';
import { play } from './sounds';
import { ANSWERS } from './answers';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** How long the presses roll before the winner is named and "Next" opens. */
const PRESS_MS = 2900;

function btn(text: string, cls: string, onClick: () => void, icon?: 'left' | 'right' | 'swap' | 'check'): HTMLButtonElement {
  return h('button', { class: `btn ${cls}`, attrs: { type: 'button' }, on: { click: onClick } }, icon ? mark(icon) : null, h('span', { text }));
}

export function createUI(ctx: UICtx<FBAction, FBSettings>): GameUI<FBPub, FBPriv> {
  const scr = new PartyScreen(ctx.mount, { className: 'fb' });
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, f: () => void) => {
    const t = setTimeout(() => (timers.delete(t), f()), ms);
    timers.add(t);
  };

  let pub!: FBPub;
  let priv: FBPriv | null = null;
  let viewer: Seat | null = null;
  let screen = '';
  let roundSeen = 0;

  /** Send an action once; the button opens again if nothing came of it (big rooms can lose a message). */
  let busy = false;
  function send(a: FBAction): void {
    busy = true;
    ctx.act(a);
    later(1600, () => {
      if (!busy) return;
      busy = false;
      render();
    });
    render();
  }

  // ---- desk: choosing cuttings ------------------------------------------------------------------

  let slots: (Cut | null)[] = [null];
  let active = 0;
  /** What is written on my written cuttings; kept until they are used. */
  const drafts: string[] = ['', ''];
  let sent: { round: number; texts: string[] } | null = null;

  const textOf = (c: Cut | null): string | null => (!c ? null : 'id' in c ? (ANSWERS[c.id] ?? null) : tooStrong(drafts[c.own]!, ctx.settings.adult) ? null : drafts[c.own] || null);
  const ready = (): boolean => slots.every((c) => textOf(c) !== null);

  const editor = new Editor((text) => (editing !== null ? (drafts[editing] = text) : undefined));
  let editing: number | null = null;
  const hand = new Hand({ pick: (c, el) => choose(c, el), trade: () => void swapHand() });
  scr.el.append(editor.el);

  scr.countdown.onLow = (sec) => {
    const mine = pub.phase === 'submit' ? onDesk() : viewer !== null && ((pub.phase === 'judge' && viewer === pub.judge) || (pub.phase === 'vote' && canVote()));
    if (mine) play('tick');
    // Time is up: a finished headline still goes out.
    if (sec === 1 && onDesk() && !busy) {
      if (editor.open) editor.commit();
      if (ready()) submit();
      else editor.close();
    }
  };

  const onDesk = (): boolean => pub.phase === 'submit' && viewer !== null && viewer !== pub.judge && !pub.submitted[viewer] && !pub.gone[viewer];

  function choose(c: Cut, el: HTMLElement): void {
    if (busy) return;
    const at = slots.findIndex((x) => sameCut(x, c));
    if ('own' in c) {
      editing = c.own;
      const slot = at >= 0 ? at : active;
      editor.show(drafts[c.own]!, at >= 0, {
        adult: ctx.settings.adult,
        preview: (text) => ({ prompt: pub.prompt, fills: slots.map((x, i) => (i === slot ? text || null : textOf(x))) }),
        paste: () => at < 0 && put(c, el, slot),
        takeOut: () => remove(slot),
      });
      if (at >= 0) later(0, () => render());
      return;
    }
    if (at >= 0) remove(at);
    else put(c, el, active);
  }

  function remove(i: number): void {
    slots[i] = null;
    active = i;
    play('lift');
    drawDesk();
  }

  function put(c: Cut, el: HTMLElement, slot: number): void {
    slots[slot] = c;
    const free = slots.findIndex((x) => x === null);
    active = free >= 0 ? free : slot;
    play('snip');
    const from = el.getBoundingClientRect();
    drawDesk();
    const to = scr.el.querySelectorAll<HTMLElement>('.fb-desk .fb-slot')[slot];
    if (!to || calm() || !el.animate || !from.width) return void play('paste');
    // The cutting tears free and lands in the headline.
    const fly = el.cloneNode(true) as HTMLElement;
    fly.classList.add('fly');
    fly.classList.remove('on');
    fly.querySelector('.fb-n')?.remove();
    Object.assign(fly.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    scr.el.append(fly);
    const r = to.getBoundingClientRect();
    const dx = r.left + r.width / 2 - from.left - from.width / 2;
    const dy = r.top + r.height / 2 - from.top - from.height / 2;
    to.animate([{ opacity: 0 }, { opacity: 0, offset: 0.8 }, { opacity: 1 }], { duration: 380 });
    const a = fly.animate(
      [
        { transform: 'none' },
        { transform: 'translate(0, -14px) rotate(-7deg)', offset: 0.25 },
        { transform: `translate(${dx}px, ${dy}px) rotate(2deg) scale(.55)`, opacity: 1, offset: 0.92 },
        { transform: `translate(${dx}px, ${dy}px) scale(.5)`, opacity: 0 },
      ],
      { duration: 380, easing: 'ease-in-out' },
    );
    a.onfinish = a.oncancel = () => fly.remove();
    later(330, () => play('paste'));
  }

  async function swapHand(): Promise<void> {
    const yes = await confirmDialog({ title: 'Swap all seven cuttings?', text: 'You get seven new ones. This works once per match.', ok: 'Swap them', cancel: 'Keep mine' });
    if (!yes || !onDesk()) return;
    slots = slots.map((c) => (c && 'own' in c ? c : null));
    active = Math.max(0, slots.indexOf(null));
    play('turn');
    send({ t: 'trade' });
  }

  function submit(): void {
    if (busy || !ready()) return;
    const cards: Played[] = slots.map((c) => ('id' in c! ? c.id : drafts[c!.own]!));
    sent = { round: pub.round, texts: slots.map((c) => textOf(c)!) };
    play('send');
    send({ t: 'play', cards });
  }

  const deskNote = h('p', { class: 'fb-note' });

  function drawDesk(): void {
    if (!onDesk()) return;
    const two = slots.length > 1;
    scr.setPrompt(
      frontPage(pub.prompt, slots.map(textOf), {
        cls: 'fb-desk',
        left: 'Tomorrow\u2019s front page',
        right: `First to ${pub.target}`,
        active: two ? active : null,
        onBlank: two ? (i) => ((active = i), play('tick'), drawDesk()) : undefined,
      }),
    );
    const ids = priv?.hand ?? [];
    const left = priv?.left ?? 0;
    hand.update({ ids, own: drafts.slice(0, left), usedUp: pub.blanks > 0 && left === 0, slots, canTrade: !pub.traded[viewer!] });
    const need = slots.filter((c) => textOf(c) === null).length;
    const go = btn(need === 0 ? (busy ? 'Sending\u2026' : 'Send this headline') : two ? (need === 2 ? 'Pick 2 cuttings' : `Now fill blank ${active + 1}`) : 'Pick a cutting', 'big primary', submit);
    go.disabled = need > 0 || busy;
    const flip = two && need === 0 ? btn('Swap', 'big fb-flip', () => ((slots = [slots[1]!, slots[0]!]), play('turn'), drawDesk()), 'swap') : null;
    flip?.setAttribute('aria-label', 'Swap blank 1 and blank 2');
    scr.setFooter(h('div', { class: 'fb-actions' }, flip, go));
  }

  // ---- newsroom ---------------------------------------------------------------------------------

  function person(s: Seat, state: string, cls: string, icon?: 'check' | 'gavel' | 'pencil'): HTMLElement {
    return h('li', { class: `fb-person ${cls}` }, avatar(name(s), s, 'sm'), h('span', { class: 'fb-person-name', text: s === viewer ? 'You' : name(s) }), icon ? mark(icon) : null, h('small', { text: state }));
  }

  function newsroom(): HTMLElement {
    const here = players.map((p) => p.seat).filter((s) => !pub.gone[s] && s !== pub.judge);
    const vote = pub.phase === 'vote';
    const done = (s: Seat) => (vote ? !!pub.voted?.[s] : pub.submitted[s]!);
    const rank = (s: Seat) => (done(s) ? 2 : pub.away[s] ? 1 : 0);
    here.sort((a, b) => rank(a) - rank(b) || a - b);
    return h(
      'ul',
      { class: 'fb-room' },
      pub.gone[pub.judge] ? null : person(pub.judge, 'judge', 'judge', 'gavel'),
      ...here.map((s) => (done(s) ? person(s, vote ? 'voted' : 'sent', 'done', 'check') : pub.away[s] ? person(s, 'away', 'away') : person(s, vote ? 'reading' : 'choosing', 'busy', 'pencil'))),
    );
  }

  function drawWaiting(): void {
    const isJudge = viewer === pub.judge;
    const mine = viewer !== null && pub.submitted[viewer];
    const fills = mine ? (sent?.round === pub.round ? sent.texts : (priv?.mine ?? []).map((c) => (c >= 0 ? (ANSWERS[c] ?? null) : 'your own words'))) : [];
    const key = `wait:${pub.round}:${fills.join('|')}`;
    if (screen !== key) {
      screen = key;
      scr.setPrompt(frontPage(pub.prompt, fills, { cls: 'fb-desk', left: mine ? 'Sent to the printers' : 'Tomorrow\u2019s front page', right: `First to ${pub.target}` }));
    }
    const todo = players.filter((p) => !pub.gone[p.seat] && p.seat !== pub.judge && !pub.submitted[p.seat] && !pub.away[p.seat]).length;
    const line = pub.gone[pub.judge]
      ? 'The judge left. When all headlines are in, you choose the winner together.'
      : isJudge
        ? 'You are the judge. You will read all headlines out and print the funniest one.'
        : mine
          ? 'Your headline is in. Nobody can see that it is yours.'
          : viewer === null
            ? 'You are watching this match.'
            : '';
    scr.setBody(line ? h('p', { class: 'fb-note strong', text: line }) : null, h('p', { class: 'fb-note', text: todo ? `${plural(todo, 'player')} still choosing` : 'Waiting for the last headlines' }), newsroom());
    scr.setFooter();
  }

  // ---- reading ----------------------------------------------------------------------------------

  /** Voting: the page I look at. Judge: whether "print this one" waits for a yes. */
  let myPage = 0;
  let sure = false;
  let shownPage = -1;

  const canVote = (): boolean => pub.phase === 'vote' && viewer !== null && viewer !== pub.judge && !pub.gone[viewer];
  const leads = (): boolean => (pub.phase === 'judge' ? viewer === pub.judge : true);

  function turn(to: number): void {
    const last = (pub.phase === 'judge' ? Math.min(pub.total, (pub.subs?.length ?? 0) + 1) : pub.total) - 1;
    if (!leads() || to < 0 || to > last) return;
    if (pub.phase === 'vote') {
      if (to === myPage) return;
      myPage = to;
      render();
    } else if (!busy && to !== pub.at) send({ t: 'show', page: to });
  }

  function drawReading(): void {
    const key = `read:${pub.round}:${pub.phase}`;
    const subs = pub.subs ?? [];
    const judging = pub.phase === 'judge';
    if (screen !== key) {
      screen = key;
      shownPage = -1;
      myPage = 0;
      sure = false;
    }
    const at = judging ? pub.at : Math.min(myPage, subs.length - 1);
    const all = subs.length === pub.total;
    const isJudge = viewer === pub.judge;

    if (at !== shownPage) {
      const back = at < shownPage;
      sure = false;
      shownPage = at;
      const page = frontPage(pub.prompt, subs[at]!.map(cardText), { cls: `fb-full ${back ? 'back' : 'turn'}`, left: `Page ${at + 1} of ${pub.total}`, right: '', story: true, max: 64 });
      const stage = h('div', { class: 'fb-stage' }, page);
      swipe(stage);
      scr.setBody(stage);
      play('turn');
    }
    const tag = scr.body.querySelector('.fb-dateline span:last-child')!;
    const mine = priv?.own === at;
    tag.textContent = mine ? 'Yours (only you see this)' : 'By: nobody knows yet';
    tag.classList.toggle('mine', mine);

    // Who is reading, and the page marks.
    const who = judging
      ? isJudge
        ? all
          ? 'You have read them all. Print the funniest one.'
          : 'Read each page out loud, then turn to the next one.'
        : all
          ? `${name(pub.judge)} has read them all and is choosing.`
          : `${name(pub.judge)} is reading. You all see the same page.`
      : isJudge
        ? 'Your time as judge ran out, so the others choose this round.'
        : `${pub.gone[pub.judge] ? 'The judge left' : 'The judge is away'}. ${viewer === null ? 'The others choose.' : 'You choose together!'}`;
    const marks = h(
      'div',
      { class: `fb-tabs${leads() ? '' : ' watch'}`, attrs: { role: 'group', 'aria-label': 'Pages' } },
      ...Array.from({ length: pub.total }, (_, i) => {
        const seen = i < subs.length;
        const cls = `fb-tab${i === at ? ' on' : ''}${seen ? '' : ' new'}${priv?.vote === i ? ' voted' : ''}`;
        if (!leads() || !seen) return h('span', { class: cls, text: String(i + 1) });
        return h('button', { class: cls, text: String(i + 1), attrs: { type: 'button', 'aria-label': `Page ${i + 1}`, 'aria-current': String(i === at) }, on: { click: () => turn(i) } });
      }),
    );
    scr.setPrompt(h('div', { class: 'fb-reader' }, h('p', { class: 'fb-note strong', text: who }), marks));
    const on = marks.children[at] as HTMLElement;
    on.parentElement!.parentElement!.scrollTop = on.offsetTop + on.offsetHeight > on.parentElement!.parentElement!.clientHeight ? 9999 : 0;
    marks.scrollLeft = on.offsetLeft - marks.offsetLeft - (marks.clientWidth - on.offsetWidth) / 2;

    const prev = btn('Back', 'big fb-step', () => turn(at - 1), 'left');
    prev.disabled = at === 0 || busy;
    const next = btn(at + 1 < subs.length || all ? 'Next' : 'Next page', `big fb-step${judging && !all ? ' primary' : ''}`, () => turn(at + 1), 'right');
    next.disabled = at >= pub.total - 1 || busy;
    if (judging && isJudge) {
      if (!all) scr.setFooter(h('div', { class: 'fb-actions' }, prev, next));
      else if (!sure) scr.setFooter(h('div', { class: 'fb-actions' }, prev, btn('Print this one', 'big primary fb-wide', () => ((sure = true), play('tick'), render())), next));
      else {
        const yes = btn(busy ? 'Printing\u2026' : 'Yes, print it', 'big primary fb-wide', () => send({ t: 'pick', page: at }), 'check');
        yes.disabled = busy;
        scr.setFooter(h('p', { class: 'fb-note strong', text: `Print page ${at + 1}? Its author gets the point.` }), h('div', { class: 'fb-actions' }, btn('Not yet', 'big', () => ((sure = false), render())), yes));
      }
    } else if (canVote()) {
      const voted = priv?.vote === at;
      const go = btn(mine ? 'Your own page' : voted ? 'Your vote' : 'Vote for this', 'big primary fb-wide', () => (play('vote'), send({ t: 'vote', page: at })), voted ? 'check' : undefined);
      go.disabled = mine || voted || busy;
      const have = pub.voted!.filter(Boolean).length;
      const note = priv?.vote != null ? `You voted for page ${priv.vote + 1}. You can still change it.` : `${plural(have, 'vote')} so far. Not for your own page.`;
      scr.setFooter(h('p', { class: 'fb-note', text: note }), h('div', { class: 'fb-actions' }, prev, go, next));
    } else if (!judging) scr.setFooter(h('p', { class: 'fb-note', text: `${plural(pub.voted!.filter(Boolean).length, 'vote')} so far` }), h('div', { class: 'fb-actions' }, prev, next));
    else scr.setFooter();
  }

  function swipe(el: HTMLElement): void {
    let x = 0;
    let y = 0;
    el.addEventListener('touchstart', (e) => ((x = e.touches[0]!.clientX), (y = e.touches[0]!.clientY)), { passive: true });
    el.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0]!.clientX - x;
      const dy = e.changedTouches[0]!.clientY - y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) turn(shownPage + (dx < 0 ? 1 : -1));
    });
  }

  const keys = (e: KeyboardEvent): void => {
    if ((pub?.phase !== 'judge' && pub?.phase !== 'vote') || (e.target as HTMLElement | null)?.matches?.('input, textarea, select') || document.querySelector('.backdrop')) return;
    if (e.key === 'ArrowRight') turn(shownPage + 1);
    else if (e.key === 'ArrowLeft') turn(shownPage - 1);
  };
  window.addEventListener('keydown', keys);

  // ---- printed ----------------------------------------------------------------------------------

  let rolled = false;
  let lead = 0;
  const byline = h('div', { class: 'fb-byline' });

  function drawPrinted(canAct: boolean): void {
    const over = pub.phase === 'over';
    const r = pub.result;
    const key = `print:${pub.round}:${pub.phase}`;
    if (screen !== key) {
      screen = key;
      lead = 0;
      rolled = false;
      const win = !!r?.pages.length;
      printedPage(true);
      scr.setBody(byline, list());
      play(win ? 'press' : 'turn');
      scr.el.classList.toggle('rolling', win && !calm());
      later(win && !calm() ? PRESS_MS : 300, () => {
        rolled = true;
        scr.el.classList.remove('rolling');
        if (win) play('bell');
        render();
      });
    }
    if (over) return scr.setFooter();
    const judge = judgeAfter(pub);
    const line = judge === viewer ? 'You are the next judge' : `Next judge: ${name(judge)}`;
    const press = (text: string, go: () => void, off: boolean) => {
      const b = h('button', { class: 'btn big primary', attrs: { type: 'button' }, on: { click: go } }, h('span', { text }), h('span', { class: 'big-sub', text: line }));
      b.disabled = off;
      return b;
    };
    if (viewer !== null && pub.away[viewer] && !canAct) scr.setFooter(press('I am back', () => send({ t: 'here' }), busy));
    else if (viewer !== null && canAct) scr.setFooter(press('Next round', () => ctx.act({ t: 'next' }), !rolled));
    else scr.setFooter(h('p', { class: 'fb-note strong', text: line }));
  }

  function printedPage(first: boolean): void {
    const r = pub.result;
    const page = r?.pages[lead];
    if (!r || page === undefined || !pub.subs || !pub.authors) {
      const why = !r
        ? 'The match ended early.'
        : r.how === 'empty'
          ? 'No headline came in, so nobody gets a point.'
          : 'Nobody voted, so nobody gets a point.';
      scr.setPrompt(h('div', { class: 'fb-printed' }, h('div', { class: 'fb-pressbox' }, frontPage(pub.prompt, [], { cls: 'fb-desk', left: 'Nothing printed' }))));
      byline.replaceChildren(h('p', { class: 'fb-note', text: why }));
      return;
    }
    const who = pub.authors[page]!;
    const how =
      r.how === 'judge'
        ? `Chosen by ${pub.judge === viewer ? 'you' : name(pub.judge)}`
        : r.how === 'vote'
          ? `Chosen by the others with ${plural(r.votes?.[page] ?? 0, 'vote')}`
          : r.how === 'solo'
            ? 'The only headline that came in, so it wins'
            : 'No judge and nobody neutral to vote, so both win';
    const more = r.pages.length > 1 ? h('div', { class: 'fb-winners' }, h('span', { text: `${r.pages.length} winners:` }), ...r.pages.map((p, i) => h('button', { class: `fb-tab${i === lead ? ' on' : ''}`, text: String(i + 1), attrs: { type: 'button', 'aria-label': `Winner ${i + 1}: ${name(pub.authors![p]!)}` }, on: { click: () => ((lead = i), printedPage(false)) } }))) : null;
    byline.replaceChildren(
      h('p', { class: 'fb-by' }, avatar(name(who), who, 'md'), h('b', { text: who === viewer ? 'You made this!' : `By ${name(who)}` }), h('span', { class: 'fb-plus', text: '+1 point' })),
      h('p', { class: 'fb-how', text: how }),
      ...(more ? [more] : []),
    );
    const sheets = first ? h('span', { class: 'fb-press', attrs: { 'aria-hidden': 'true' } }, h('i'), h('i'), h('i'), h('i')) : null;
    const front = frontPage(pub.prompt, pub.subs[page]!.map(cardText), { cls: 'fb-desk', left: 'Printed today', right: `Round ${pub.round}` });
    scr.setPrompt(h('div', { class: `fb-printed${first ? ' roll' : ''}` }, h('div', { class: 'fb-pressbox' }, sheets, front)));
  }

  /** Everybody once: what they sent, and the score. */
  function list(): HTMLElement {
    const r = pub.result;
    const pageOf = (s: Seat) => pub.authors?.indexOf(s) ?? -1;
    const won = (s: Seat) => !!r?.pages.includes(pageOf(s));
    const order = players.map((p) => p.seat).sort((a, b) => Number(won(b)) - Number(won(a)) || Number(pageOf(b) >= 0) - Number(pageOf(a) >= 0) || pub.scores[b]! - pub.scores[a]! || a - b);
    return h(
      'ol',
      { class: 'fb-sent' },
      ...order.map((s, i) => {
        const p = pageOf(s);
        const cards = p >= 0 ? pub.subs![p]! : null;
        const votes = p >= 0 ? r?.votes?.[p] : undefined;
        const alone = won(s) && r!.pages.length === 1;
        const kids: Child[] = alone
          ? [h('span', { class: 'fb-strip', text: 'made the front page' })]
          : cards
          ? cards.map((c, j) => h('span', { class: 'fb-strip' }, cards.length > 1 ? h('small', { text: `${j + 1}` }) : null, cardText(c)))
          : [h('span', { class: 'fb-none', text: pub.gone[s] ? 'left the match' : s === pub.judge ? 'was the judge' : pub.submitted[s] ? 'sent a headline' : pub.away[s] ? 'is away' : 'sent nothing' })];
        const li = h(
          'li',
          { class: `fb-sent-row${won(s) ? ' won' : ''}${s === viewer ? ' me' : ''}` },
          avatar(name(s), s, 'sm'),
          h('div', { class: 'fb-sent-main' }, h('b', {}, s === viewer ? 'You' : name(s), votes !== undefined ? h('small', { text: ` ${plural(votes, 'vote')}` }) : null), h('div', { class: 'fb-strips' }, ...kids)),
          h('span', { class: 'fb-pts' }, h('b', { text: String(pub.scores[s]) }), pub.scores[s] === 1 ? 'point' : 'points'),
        );
        li.style.setProperty('--d', `${Math.min(i, 10) * 60}ms`);
        return li;
      }),
    );
  }

  // ---- frame ------------------------------------------------------------------------------------

  let canActNow = false;
  function render(): void {
    const judge = viewer === pub.judge ? 'You are the judge' : pub.gone[pub.judge] ? 'No judge' : `Judge: ${name(pub.judge)}`;
    scr.setHeader(`Round ${pub.round}`, pub.phase === 'over' ? 'Last round' : judge);
    scr.countdown.sync(pub.timer?.n ?? null, pub.timer?.limitMs ?? 0);
    editor.countdown.sync(pub.timer?.n ?? null, pub.timer?.limitMs ?? 0);
    if (pub.round !== roundSeen) {
      roundSeen = pub.round;
      slots = Array<Cut | null>(blanksOf(pub.prompt)).fill(null);
      active = 0;
      if (pub.phase === 'submit') play('round');
    }
    scr.el.dataset.phase = pub.phase;
    if (pub.phase !== 'result' && pub.phase !== 'over') scr.el.classList.remove('rolling');
    if (!onDesk() && editor.open) editor.close();

    if (onDesk()) {
      const key = `desk:${pub.round}`;
      // A swapped hand: cuttings that are gone cannot stay in the headline.
      const before = slots.length;
      slots = slots.map((c) => (c && 'id' in c && priv && !priv.hand.includes(c.id) ? null : c && 'own' in c && priv && c.own >= priv.left ? null : c));
      if (slots.length === before && slots[active] !== null && slots.includes(null)) active = slots.indexOf(null);
      const todo = players.filter((p) => !pub.gone[p.seat] && p.seat !== pub.judge && !pub.submitted[p.seat] && !pub.away[p.seat] && p.seat !== viewer).length;
      deskNote.textContent = todo ? `${plural(todo, 'other')} still choosing` : 'Everybody is waiting for your headline';
      if (screen !== key) {
        screen = key;
        scr.setBody(hand.el, deskNote);
      }
      drawDesk();
    } else if (pub.phase === 'submit') drawWaiting();
    else if (pub.phase === 'judge' || pub.phase === 'vote') drawReading();
    else drawPrinted(canActNow);
  }

  return {
    update(view: FBView, v, canAct) {
      const was = pub as FBPub | undefined;
      pub = view.pub;
      priv = view.priv;
      viewer = v;
      canActNow = canAct;
      busy = false;
      // My written cutting is used: clear it, keep the other one.
      if (sent && viewer !== null && pub.submitted[viewer] && was && !was.submitted[viewer]) {
        const used = slots.flatMap((c) => (c && 'own' in c ? [c.own] : []));
        for (const i of used.sort((a, b) => b - a)) drafts.splice(i, 1);
        while (drafts.length < 2) drafts.push('');
      }
      render();
    },
    destroy() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      window.removeEventListener('keydown', keys);
      editor.destroy();
      hand.destroy();
      scr.destroy();
    },
  };
}

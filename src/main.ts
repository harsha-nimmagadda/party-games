import './style.css';
import { codeFromHash } from './net';
import { App } from './shell/app';
import { handleBigInvite } from './shell/big/room';

const root = document.getElementById('ui')!;
const app = new App(root);
app.home();

/** Invite links look like .../#join=ABC123 (online room) or .../#big=<roomId>[&k=pw] (big room). */
function handleHash(): void {
  if (handleBigInvite(app)) return;
  const code = codeFromHash(location.hash);
  if (!code) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (app.prefs.name.trim()) void app.joinOnline(code);
  else app.joinDialog(code);
}
handleHash();
window.addEventListener('hashchange', handleHash);

// Fade out the boot splash once the first screen is in place. rAF does not run in background tabs, so a timer backs it up.
const hideBoot = () => {
  const boot = document.getElementById('boot');
  if (!boot || boot.classList.contains('done')) return;
  boot.classList.add('done');
  setTimeout(() => boot.remove(), 400);
};
requestAnimationFrame(hideBoot);
setTimeout(hideBoot, 300);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    /* offline support is optional */
  });
}

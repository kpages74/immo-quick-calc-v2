// Nachfedern am oberen und unteren Seitenrand (Finger und Mausrad). Die Seite scrollt über das Fenster.
// Verschoben wird nur .app per transform; Leiste, Statusmeldung und Dialoge bleiben stehen.
// Ruhezustand: kein transform (leer), damit position:fixed-Kinder nicht verrutschen.
import { reducedMotion } from './controls.js';

const SPRING = 'transform .45s cubic-bezier(.2,.9,.3,1.15)';
const WHEEL_FACTOR = 0.35;
const WHEEL_RESET_MS = 90;
// Berührungen hier lösen kein Nachfedern aus: Schieberegler, Halteknöpfe, Eingabefelder, offene Dialoge.
const TOUCH_EXCLUDE = 'input, textarea, select, input[type=range], .hold-btn, dialog[open]';

/** Angezeigte Verschiebung bei gezogener Strecke o über den Rand (mit Widerstand). Vorzeichen bleibt erhalten. */
export function rub(o) {
  const d = window.innerHeight;
  return (o * d * 0.55) / (d + 0.55 * Math.abs(o));
}

/** Nachfedern einrichten. Ohne .app (sollte nicht vorkommen) passiert nichts. */
export function installRubberBand() {
  const app = document.querySelector('.app');
  if (!app) return;

  let raw = 0; // ungedämpfte Strecke über den Rand: positiv oben, negativ unten
  let gesture = null; // Touch-Geste: { y } oder null, wenn nicht zugelassen
  let wheelTimer = 0;
  let springTimer = 0;

  const atTop = () => window.scrollY <= 0;
  const atBottom = () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;

  // Nicht federn: reduzierte Bewegung, offener Dialog oder fokussiertes Eingabefeld.
  const blocked = () => reducedMotion()
    || Boolean(document.querySelector('dialog[open]'))
    || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);

  const touchExcluded = (target) => {
    if (target?.closest?.(TOUCH_EXCLUDE)) return true;
    for (let el = target; el && el.nodeType === 1; el = el.parentElement) {
      if (getComputedStyle(el).touchAction === 'none') return true;
    }
    return false;
  };

  const setShift = () => {
    const shown = rub(raw);
    app.style.transition = '';
    app.style.transform = shown ? `translateY(${shown.toFixed(2)}px)` : '';
  };

  const springBack = () => {
    raw = 0;
    clearTimeout(wheelTimer);
    if (!app.style.transform) return;
    if (reducedMotion()) {
      app.style.transform = '';
      return;
    }
    app.style.transition = SPRING;
    app.style.transform = '';
    const done = () => {
      app.style.transition = '';
      app.removeEventListener('transitionend', done);
      clearTimeout(springTimer);
    };
    app.addEventListener('transitionend', done);
    springTimer = setTimeout(done, 700); // Rückfall, falls kein transitionend kommt
  };

  const onTouchStart = (e) => {
    if (e.touches.length !== 1 || blocked() || touchExcluded(e.target)) {
      gesture = null;
      return;
    }
    gesture = { y: e.touches[0].clientY };
  };

  const onTouchMove = (e) => {
    if (!gesture) return;
    if (e.touches.length !== 1 || blocked()) {
      gesture = null;
      if (raw !== 0) springBack();
      return;
    }
    const y = e.touches[0].clientY;
    const dy = y - gesture.y;
    gesture.y = y;
    // Ohne gezogene Strecke nur am Rand und nur in die Randrichtung eingreifen; sonst normal scrollen.
    if (raw === 0 && !((atTop() && dy > 0) || (atBottom() && dy < 0))) return;
    const before = raw;
    raw += dy;
    if (before !== 0 && Math.sign(raw) !== Math.sign(before)) {
      // Über die Ruhelage zurück: Feder aufheben und normal scrollen lassen.
      raw = 0;
      setShift();
      return;
    }
    e.preventDefault();
    setShift();
  };

  const onTouchEnd = () => {
    gesture = null;
    if (raw !== 0) springBack();
  };

  const onWheel = (e) => {
    if (e.ctrlKey) return; // Pinch-Zoom des Trackpads
    if (blocked()) {
      if (raw !== 0) springBack();
      return;
    }
    if (raw === 0 && !((atTop() && e.deltaY < 0) || (atBottom() && e.deltaY > 0))) return;
    const before = raw;
    raw += -e.deltaY * WHEEL_FACTOR; // oben: Mausrad nach oben, unten: nach unten
    if (before !== 0 && Math.sign(raw) !== Math.sign(before)) raw = 0;
    setShift();
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(springBack, WHEEL_RESET_MS);
  };

  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('touchcancel', onTouchEnd, { passive: true });
  window.addEventListener('wheel', onWheel, { passive: true });
}

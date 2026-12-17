// Bausteine der Oberfläche: Elemente erzeugen, Text und Schrift einpassen. Nur DOM-API (createElement, textContent).

/** Element mit Klasse und Text erzeugen. Text wird als Text gesetzt, nie als Markup. */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Hinweistext setzen; ohne Text bleibt der Knoten ausgeblendet. */
export function setHint(node, text) {
  node.textContent = text ?? '';
  node.hidden = !text;
}

/** Schriftgröße verkleinern, bis der Text in die Breite passt (mindestens 60 %). */
export function fitText(node) {
  node.style.fontSize = '';
  const width = node.clientWidth;
  const needed = node.scrollWidth;
  if (width > 0 && needed > width + 1) {
    const base = parseFloat(getComputedStyle(node).fontSize);
    const min = base * 0.6;
    let size = Math.max(min, (base * width) / needed);
    node.style.fontSize = `${size}px`;
    // Die Breite ist nicht exakt proportional zur Schrift: in kleinen Schritten nachverkleinern.
    while (node.scrollWidth > width + 1 && size > min) {
      size = Math.max(min, size - 0.25);
      node.style.fontSize = `${size}px`;
    }
  }
}

// Messfeld für Eingabefelder: gleiche Schrift wie das Feld, außerhalb des sichtbaren Layouts.
let probe = null;

/** Schrift eines Zahlenfeldes (Pill) verkleinern, damit der Inhalt ohne Auslassung passt (mindestens 60 %). */
export function fitPill(input) {
  input.style.fontSize = '';
  const width = input.clientWidth;
  if (width <= 0) return;
  const cs = getComputedStyle(input);
  if (!probe) {
    probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;left:-9999px;top:0;';
    document.body.append(probe);
  }
  probe.style.fontFamily = cs.fontFamily;
  probe.style.fontWeight = cs.fontWeight;
  probe.style.fontVariantNumeric = 'tabular-nums';
  probe.style.fontSize = cs.fontSize;
  probe.textContent = input.value;
  const avail = width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const needed = probe.getBoundingClientRect().width;
  if (avail > 0 && needed > avail) {
    const base = parseFloat(cs.fontSize);
    input.style.fontSize = `${Math.max(base * 0.6, (base * avail * 0.98) / needed)}px`;
  }
}

// MARK: - Bewegung: Umschalter, Regler, Halten

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const segs = new Set();
let segResizeBound = false;

/**
 * Gleitender Hintergrund-Indikator eines Umschalters (.seg). Der gedrückte Knopf (aria-pressed="true") bekommt ihn;
 * ohne gedrückten Knopf ist er unsichtbar. Die Kante in Bewegungsrichtung läuft zuerst (CSS: .seg-ind[data-dir]).
 * instant: ohne Gleitbewegung positionieren (erste Anzeige, Größenänderung).
 */
export function syncSeg(seg, instant = false) {
  if (!segResizeBound) {
    segResizeBound = true;
    window.addEventListener('resize', () => syncSegs(true));
  }
  segs.add(seg);
  let ind = seg.querySelector(':scope > .seg-ind');
  if (!ind) {
    ind = el('span', 'seg-ind');
    ind.setAttribute('aria-hidden', 'true');
    seg.prepend(ind);
  }
  // Ausgeblendeter Umschalter lässt sich nicht messen: beim nächsten Anzeigen ohne Gleitbewegung.
  if (seg.offsetWidth === 0) {
    ind.dataset.ready = '';
    return;
  }
  const btn = seg.querySelector(':scope > .seg-btn[aria-pressed="true"]');
  if (!btn) {
    ind.hidden = true;
    return;
  }
  const left = btn.offsetLeft;
  const right = seg.clientWidth - (left + btn.offsetWidth);
  const glide = ind.dataset.ready === '1' && !instant;
  ind.hidden = false;
  if (glide) {
    const prev = Number(ind.dataset.left);
    if (left !== prev) ind.dataset.dir = left > prev ? 'right' : 'left';
  } else {
    ind.style.transition = 'none';
  }
  ind.style.left = `${left}px`;
  ind.style.right = `${right}px`;
  if (!glide) {
    void ind.offsetWidth; // Position ohne Übergang übernehmen, dann Übergänge wieder zulassen
    ind.style.transition = '';
  }
  ind.dataset.left = String(left);
  ind.dataset.ready = '1';
}

/** Alle bekannten Umschalter neu ausrichten (nach Sichtbarkeitswechsel oder Größenänderung). */
export function syncSegs(instant = false) {
  for (const seg of segs) {
    if (seg.isConnected) syncSeg(seg, instant);
    else segs.delete(seg);
  }
}

/**
 * Gedrückt halten statt Klick: Der Knopf füllt sich (Klasse is-holding, Balken .hold-fill) und ruft nach ms
 * Millisekunden onConfirm. Loslassen, Verlassen oder Abbrechen ohne Aktion. Leertaste/Enter: keydown startet, keyup bricht ab.
 */
export function holdToConfirm(button, onConfirm, ms = 1200) {
  let timer = 0;
  const start = () => {
    if (timer) return;
    button.classList.add('is-holding');
    timer = setTimeout(() => {
      timer = 0;
      button.classList.remove('is-holding');
      onConfirm();
    }, ms);
  };
  const cancel = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    button.classList.remove('is-holding');
  };
  const isKey = (event) => event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar';

  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    start();
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) button.addEventListener(type, cancel);
  button.addEventListener('contextmenu', (event) => event.preventDefault());
  button.addEventListener('keydown', (event) => {
    if (!isKey(event)) return;
    event.preventDefault();
    if (!event.repeat) start();
  });
  button.addEventListener('keyup', (event) => {
    if (!isKey(event)) return;
    event.preventDefault();
    cancel();
  });
}

/**
 * Wertblase über dem Daumen eines Reglers. Erscheint nur beim Ziehen (pointerdown), neigt sich mit der
 * Zuggeschwindigkeit wie ein Pendel (entgegen der Zugrichtung, max. ±20°) und schwingt mit Dämpfung auf 0° zurück.
 * wrap: position:relative um den Regler. bubble: aria-hidden Blase in wrap. format(): Anzeigetext.
 * Mit prefers-reduced-motion keine Neigung (Blase wird trotzdem ein- und ausgeblendet).
 */
export function valueBubble({ slider, wrap, bubble, format }) {
  const MAX_DEG = 20;
  const DEG_PER_PX_MS = 25;
  const STIFFNESS = 120;
  const DAMPING = 12;
  const STEP = 1 / 60;
  let dragging = false;
  let lastX = null;
  let lastT = 0;
  let lastMove = 0;
  let vel = 0; // px je ms
  let angle = 0;
  let omega = 0;
  let frame = 0;

  const fraction = () => {
    const min = Number(slider.min);
    const span = Number(slider.max) - min;
    return span > 0 ? Math.min(Math.max((Number(slider.value) - min) / span, 0), 1) : 0;
  };
  // Mitte des Daumens (22 px breit) in px relativ zum Regler.
  const thumbX = () => 11 + fraction() * (wrap.clientWidth - 22);

  const setTilt = () => {
    bubble.style.transform = `translateX(-50%) rotate(${angle.toFixed(2)}deg)`;
  };

  const place = () => {
    const width = wrap.clientWidth;
    const bw = bubble.offsetWidth;
    const x = thumbX();
    const left = bw > 0 && bw < width ? Math.min(Math.max(x, bw / 2), width - bw / 2) : x;
    bubble.style.left = `${left}px`;
  };

  const tick = (now) => {
    frame = 0;
    const moving = dragging && now - lastMove < 120;
    const speed = Math.max(-MAX_DEG, Math.min(MAX_DEG, vel * DEG_PER_PX_MS));
    const goal = moving ? -speed : 0;
    omega += (-STIFFNESS * (angle - goal) - DAMPING * omega) * STEP;
    angle += omega * STEP;
    setTilt();
    if (!dragging && Math.abs(angle) < 0.05 && Math.abs(omega) < 0.05) {
      angle = 0;
      omega = 0;
      setTilt();
      return;
    }
    frame = requestAnimationFrame(tick);
  };

  const kick = () => {
    if (!frame && !reducedMotion()) frame = requestAnimationFrame(tick);
  };

  slider.addEventListener('pointerdown', () => {
    dragging = true;
    lastX = null;
    vel = 0;
    bubble.textContent = format();
    place();
    setTilt(); // zentriert die Blase über dem Daumen (translateX -50 %)
    bubble.classList.add('is-on');
  });

  slider.addEventListener('input', () => {
    if (!dragging) return; // Tastatur und Schritte ohne Ziehen zeigen keine Blase
    bubble.textContent = format();
    place();
    const t = performance.now();
    const x = thumbX();
    if (lastX !== null && t > lastT) vel = (vel + (x - lastX) / (t - lastT)) / 2;
    lastX = x;
    lastT = t;
    lastMove = t;
    kick();
  });

  const release = () => {
    dragging = false;
    bubble.classList.remove('is-on');
    kick();
  };
  for (const type of ['pointerup', 'pointercancel', 'touchend', 'change']) slider.addEventListener(type, release);
}

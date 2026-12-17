// Einstieg der Oberfläche Immo Quick-Calc 2.0. Besitzer der Sitzung und der gespeicherten Listen (Objekte, Preisliste).
// Zustand ist eine Sitzung aus js/session.js, gespeichert über js/store.js. Alle Texte kommen aus js/present.js,
// die Feldanzeige aus js/format.js, Eingaben werden mit parseNumber gelesen. Hier steht keine Formel.
// Jede Änderung läuft über js/session.js, danach speichern und neu zeichnen.
import {
  loadSession, saveSession, loadDefaults, loadObjects, saveObjects,
  loadPriceList, savePriceList, clearPriceList as removePriceList,
} from '../store.js';
import { setInput, setText, setMode, switchKind, resetGroup } from '../session.js';
import { presentResult, presentScenarios, fieldHint, fieldLabel, visibleFields, fieldRange, REQUIRED_SALE_LABEL } from '../present.js';
import { parkingMode, PARKING_MODE } from '../calc.js';
import { FIELDS, GROUPS, setDefaultOverrides } from '../fields.js';
import { Fmt, fieldDisplay, parseNumber } from '../format.js';
import { cleanLibrary } from '../library.js';
import { cleanPriceList } from '../pricelist.js';
import { el, setHint, fitText, fitPill, syncSeg, syncSegs, valueBubble, reducedMotion } from './controls.js';
import { installScrollKeeper, tapOutsideBlurs } from './scroll.js';
import { initDialogs } from './dialogs.js';
import { initObjects, renderObjects } from './objects.js';
import { initSettings, renderSettings } from './settings.js';
import { initActions, updateActions, checkIncomingLink } from './actions.js';
import { createPriceBox } from './pricebox.js';
import { initQuickie, isQuickieActive, setQuickieActive, renderQuickie } from './quickie.js';
import { createExposeBox } from './exposebox.js';
import { installRubberBand } from './rubberband.js';

const AMPEL_TEXT = Object.freeze({ gruen: 'Grün', gelb: 'Gelb', rot: 'Rot' });
const VIEWS = Object.freeze(['rechner', 'objekte', 'einstellungen']);

const $ = (id) => document.getElementById(id);
const formEl = $('form');

// Eigene Standardwerte zuerst, danach die Sitzung: neue Kalkulationen nutzen sonst die Werksstandards.
setDefaultOverrides(loadDefaults());
let session = loadSession();
let objects = loadObjects();
let pricelist = loadPriceList();
let formKey = '';
let widgets = [];
let scenarioBox = null;
const groupOpen = {};
// Offene Erklärungen überleben das Neuzeichnen. Schlüssel: field:<Feld> oder note:<Nummer>.
const openHelp = new Set();
// Markierungen aus „Exposé einlesen“ im Rechner: Feldschlüssel → 'filled' (übernommen) | 'missing' (fehlt).
// Sie gelten, bis das Feld selbst geändert oder die Art gewechselt wird (marksKind = Art der Markierung).
const marks = new Map();
let marksKind = null;

// MARK: - Zustand

/** Jede Änderung: neue Sitzung übernehmen, speichern, neu zeichnen. */
function commit(next) {
  session = next;
  saveSession(undefined, session);
  render();
}

/** Neue Sitzung setzen (Objekt öffnen, Link, Neu, Zurücksetzen): Formular neu aufbauen, speichern, neu zeichnen. */
function replaceSession(next) {
  session = next;
  formKey = '';
  $('import-banner').hidden = true; // Hinweis „Übernommen aus …“ gehört nur zur zuletzt übernommenen Kalkulation
  saveSession(undefined, session);
  render();
}

/**
 * Ergebnis des Exposé-Blocks im Rechner (js/ui/exposebox.js, Werte je Seite aus js/expose.js): Werte über die Sitzung
 * übernehmen, gefundene Felder grün, fehlende gelb markieren. Ein Kaufpreis schaltet auf „Angebot prüfen“.
 */
function uebernehmenExpose(res) {
  marks.clear();
  marksKind = session.calc.kind;
  if (!res.werte) {
    render();
    return;
  }
  let next = session;
  for (const [key, value] of Object.entries(res.werte)) {
    if (value === null) {
      marks.set(key, 'missing');
    } else {
      marks.set(key, 'filled');
      next = setInput(next, key, value);
    }
  }
  if (res.werte.offerPrice !== null) next = setMode(next, 'check');
  commit(next);
}

/** Exposé-Block im Rechner: steht in der Eingabespalte über dem Formular, bleibt beim Neuaufbau erhalten. */
const exposeRechner = createExposeBox({ getArt: () => session.calc.kind, onErgebnis: uebernehmenExpose });

/** Zugriff für die Module der Oberfläche. Speichern der Listen geschieht über js/store.js. */
const ctx = {
  getSession: () => session,
  commit,
  replaceSession,
  showView,
  render,
  getObjects: () => objects,
  setObjects(list) {
    objects = cleanLibrary(list);
    return saveObjects(undefined, objects);
  },
  getPriceList: () => pricelist,
  setPriceList(data) {
    pricelist = cleanPriceList(data);
    return savePriceList(undefined, pricelist);
  },
  clearPriceList() {
    pricelist = cleanPriceList(null);
    return removePriceList(undefined);
  },
  /** Quickie beenden (ohne Neuzeichnen): z. B. vor dem Öffnen eines Objekts über einen Link. */
  leaveQuickie: () => setQuickieActive(false),
};

/** Anzeige eines Zahlenfeldes ohne Fokus. Ohne Wert (Angebotspreis) leer. */
function displayOf(key, value) {
  if (value === null || value === undefined) return '';
  return fieldDisplay(FIELDS[key], value);
}

/** Schlüssel, bei dessen Änderung sich die Menge der sichtbaren Felder ändert: nur dann wird das Formular neu aufgebaut. */
// Erlaubt einen Zeilenumbruch nach dem Schrägstrich (unsichtbares Trennzeichen), damit schmale Bildschirme nicht mitten im Wort trennen.
const breakable = (text) => String(text).replace(/\//g, "/\u200b");
const formKeyOf = (s) => `${s.calc.kind}|${s.mode}|${parkingMode(s.calc.inputs) !== PARKING_MODE.KEINE}`;

// MARK: - Zahlenfeld, Schalter, Textfeld

/**
 * Fragezeichen-Knopf und Erklärungskasten. Der Kasten wird nur ein- oder ausgeblendet, nicht neu aufgebaut,
 * damit Scrollposition und Formular beim Klick unverändert bleiben.
 */
function helpPair(key, label, text) {
  const id = `help-${key.replace(/[^A-Za-z0-9_-]/g, '-')}`;
  const box = el('div', 'help-box', text);
  box.id = id;
  box.hidden = !openHelp.has(key);

  // Das Zeichen „?“ kommt aus dem CSS (::before), der Knopf bleibt ohne Text.
  const button = el('button', 'help-btn');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-controls', id);
  button.setAttribute('aria-expanded', String(!box.hidden));

  const toggle = () => {
    const open = !openHelp.has(key);
    if (open) openHelp.add(key);
    else openHelp.delete(key);
    box.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', toggle);
  button.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && openHelp.has(key)) {
      event.preventDefault();
      toggle();
    }
  });
  return { button, box };
}

function numberRow(key) {
  const spec = FIELDS[key];
  const root = el('div', 'row');
  const head = el('div', 'row-head');
  const labelWrap = el('div', 'label-wrap');
  const labelLine = el('div', 'label-line');
  const labelText = el('span', 'label', breakable(spec.label));
  labelLine.append(labelText);
  let helpBox = null;
  if (spec.help) {
    const pair = helpPair(`field:${key}`, `Erklärung: ${spec.label}`, spec.help);
    labelLine.append(pair.button);
    helpBox = pair.box;
  }
  labelWrap.append(labelLine);

  const pill = el('input', 'pill');
  pill.type = 'text';
  pill.inputMode = 'decimal';
  pill.enterKeyHint = 'done';
  pill.autocomplete = 'off';
  pill.spellcheck = false;
  pill.setAttribute('aria-label', spec.label);
  pill.setAttribute('data-number-field', '');
  pill.dataset.focusKey = `pill:${key}`;
  if (key === 'offerPrice') pill.placeholder = '… €';
  head.append(labelWrap, pill);

  const slider = el('input', 'slider');
  slider.type = 'range';
  slider.setAttribute('aria-label', spec.label);
  slider.dataset.focusKey = `slider:${key}`;

  // Wrapper nur für die Wertblase über dem Daumen (absolut, belegt keinen Platz).
  const sliderWrap = el('div', 'slider-wrap');
  const bubble = el('span', 'slider-bubble');
  bubble.setAttribute('aria-hidden', 'true');
  sliderWrap.append(slider, bubble);

  const hint = el('div', 'hint');
  root.append(head, sliderWrap, hint);
  if (helpBox) root.append(helpBox);

  // Bearbeitungstext beim Fokus. null = nicht im Bearbeitungsmodus.
  let editStart = null;

  // Eigene Eingabe in dieses Feld hebt die Markierung aus dem Exposé auf.
  const unmark = () => {
    marks.delete(key);
    pill.classList.remove('filled', 'missing');
  };

  pill.addEventListener('focus', () => {
    const value = session.calc.inputs[key];
    editStart = value === null || value === undefined ? '' : Fmt.editingNumber(value);
    pill.value = editStart;
    fitPill(pill);
    pill.select();
  });

  // Übernahme nur bei geändertem und gültigem Text. Ungültig oder leer: alter Wert.
  pill.addEventListener('blur', () => {
    const start = editStart;
    editStart = null;
    if (start !== null && pill.value !== start) {
      const text = pill.value.trim();
      if (key === 'offerPrice' && text === '') {
        commit(setInput(session, key, null));
        return;
      }
      const parsed = parseNumber(text);
      if (parsed !== null) {
        commit(setInput(session, key, parsed));
        return;
      }
    }
    pill.value = displayOf(key, session.calc.inputs[key]);
    fitPill(pill);
  });

  pill.addEventListener('input', unmark);

  pill.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      pill.blur();
    }
  });

  slider.addEventListener('input', () => {
    unmark();
    commit(setInput(session, key, Number(slider.value)));
  });
  valueBubble({ slider, wrap: sliderWrap, bubble, format: () => displayOf(key, session.calc.inputs[key]) });

  const update = (s) => {
    const value = s.calc.inputs[key];
    // Bezeichnung kann sich mit dem Modus ändern (z. B. Stellplatzmiete „davon …“).
    const label = fieldLabel(s, key);
    if (labelText.textContent !== breakable(label)) labelText.textContent = breakable(label);
    pill.setAttribute('aria-label', label);
    slider.setAttribute('aria-label', label);
    // Das gerade bearbeitete Feld wird nicht überschrieben.
    if (document.activeElement !== pill) {
      pill.value = displayOf(key, value);
      fitPill(pill);
    }
    const range = fieldRange(s, key);
    if (range) {
      slider.min = String(range.min);
      slider.max = String(range.max);
      slider.step = String(range.step);
      const span = range.max - range.min;
      const v = value ?? 0;
      const fraction = span > 0 ? Math.min(Math.max((v - range.min) / span, 0), 1) : 0;
      slider.style.setProperty('--pos', `${fraction * 100}%`);
    }
    slider.value = String(value ?? 0);
    setHint(hint, fieldHint(s, key));
    const mark = marks.get(key);
    pill.classList.toggle('filled', mark === 'filled');
    pill.classList.toggle('missing', mark === 'missing');
  };

  return { node: root, update };
}

function switchRow(key) {
  const spec = FIELDS[key];
  const root = el('div', 'row row-switch');
  const head = el('div', 'row-head');
  const labelWrap = el('div', 'label-wrap');
  const labelLine = el('div', 'label-line');
  labelLine.append(el('span', 'label', breakable(spec.label)));
  let helpBox = null;
  if (spec.help) {
    const pair = helpPair(`field:${key}`, `Erklärung: ${spec.label}`, spec.help);
    labelLine.append(pair.button);
    helpBox = pair.box;
  }
  labelWrap.append(labelLine);

  const btn = el('button', 'switch');
  btn.type = 'button';
  btn.setAttribute('role', 'switch');
  btn.setAttribute('aria-label', spec.label);
  btn.dataset.focusKey = `switch:${key}`;
  const knob = el('span', 'switch-knob');
  btn.append(knob);
  // Dehnen beim Umschalten nur nach Klick (nicht beim Neuzeichnen). Ende der Animation nimmt die Klasse wieder weg.
  btn.addEventListener('animationend', (event) => {
    if (event.target === knob) btn.classList.remove('is-squash');
  });
  btn.addEventListener('click', () => {
    btn.classList.remove('is-squash');
    void btn.offsetWidth; // Animation auch bei schnellem Doppelklick neu starten
    btn.classList.add('is-squash');
    commit(setInput(session, key, session.calc.inputs[key] !== true));
  });

  head.append(labelWrap, btn);
  root.append(head);
  if (helpBox) root.append(helpBox);

  const update = (s) => {
    const on = s.calc.inputs[key] === true;
    btn.setAttribute('aria-checked', String(on));
    btn.classList.toggle('is-on', on);
  };
  return { node: root, update };
}

/**
 * Auswahl mit Segment-Knöpfen (unit 'choice'), z. B. Stellplatz-/Garagenmiete: Keine · Separat · In Kaltmiete.
 * Die Knöpfe stehen in options der Feldspezifikation; aria-pressed zeigt die gewählte Option.
 */
function choiceRow(key) {
  const spec = FIELDS[key];
  const root = el('div', 'row row-choice');
  const head = el('div', 'row-head');
  const labelWrap = el('div', 'label-wrap');
  const labelLine = el('div', 'label-line');
  labelLine.append(el('span', 'label', breakable(spec.label)));
  let helpBox = null;
  if (spec.help) {
    const pair = helpPair(`field:${key}`, `Erklärung: ${spec.label}`, spec.help);
    labelLine.append(pair.button);
    helpBox = pair.box;
  }
  labelWrap.append(labelLine);
  head.append(labelWrap);

  const seg = el('div', 'seg seg-mode');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', spec.label);
  const buttons = spec.options.map((option) => {
    const btn = el('button', 'seg-btn', option.label);
    btn.type = 'button';
    btn.dataset.value = option.value;
    btn.dataset.focusKey = `choice:${key}:${option.value}`;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      if (session.calc.inputs[key] !== option.value) commit(setInput(session, key, option.value));
    });
    seg.append(btn);
    return btn;
  });

  root.append(head, seg);
  if (helpBox) root.append(helpBox);

  const update = (s) => {
    const value = s.calc.inputs[key];
    for (const btn of buttons) btn.setAttribute('aria-pressed', String(btn.dataset.value === value));
    syncSeg(seg);
  };
  return { node: root, update };
}

function textRow(label, key, max) {
  const root = el('div', 'row');
  const wrap = el('label', 'text-field');
  wrap.append(el('span', 'label', label));
  const input = el('input', 'text-input');
  input.type = 'text';
  input.maxLength = max;
  input.autocomplete = 'off';
  input.dataset.focusKey = `text:${key}`;
  input.addEventListener('input', () => {
    commit(setText(session, key, input.value));
  });
  wrap.append(input);
  root.append(wrap);

  const update = (s) => {
    const value = s.calc[key] ?? '';
    if (document.activeElement !== input && input.value !== value) input.value = value;
  };
  return { node: root, update };
}

/** Notizfeld zum Objekt. Erscheint im PDF. */
function noteRow() {
  const root = el('div', 'row');
  const wrap = el('label', 'text-field');
  wrap.append(el('span', 'label', 'Notiz'));
  const area = el('textarea', 'text-input text-area');
  area.rows = 3;
  area.maxLength = 2000;
  area.addEventListener('input', () => {
    commit(setText(session, 'note', area.value));
  });
  wrap.append(area);
  root.append(wrap, el('div', 'hint', 'Erscheint im PDF.'));

  const update = (s) => {
    const value = s.calc.note ?? '';
    if (document.activeElement !== area && area.value !== value) area.value = value;
  };
  return { node: root, update };
}

// MARK: - Formular

function addWidget(parent, widget) {
  parent.append(widget.node);
  widgets.push(widget);
}

/** Abschnitt als Details-Element mit Titel und Knopf „Standard“. Der Projekt-Abschnitt startet eingeklappt. */
function groupBody(group) {
  const details = el('details', 'group');
  details.dataset.group = group.key;
  details.open = groupOpen[group.key] ?? !group.collapsed;
  details.addEventListener('toggle', () => {
    groupOpen[group.key] = details.open;
  });
  details.append(el('summary', 'group-title', group.title));

  const body = el('div', 'group-body');
  const bar = el('div', 'group-bar');
  const standard = el('button', 'std-btn', 'Standard');
  standard.type = 'button';
  standard.dataset.focusKey = `std:${group.key}`;
  standard.addEventListener('click', () => {
    commit(resetGroup(session, group.key));
  });
  bar.append(standard);
  body.append(bar);
  details.append(body);
  return { details, body };
}

function buildForm() {
  // Fokus auf Schalter oder Standard-Knopf merken, damit er nach dem Neuaufbau erhalten bleibt.
  const focused = document.activeElement?.dataset?.focusKey ?? '';
  widgets = [];
  scenarioBox = null;
  formEl.replaceChildren();

  const s = session;
  const visible = visibleFields(s);
  // Im Modus „Angebot prüfen“ steht der Angebotspreis oben.
  const order = s.mode === 'check'
    ? [...GROUPS.filter((g) => g.key === 'pruefung'), ...GROUPS.filter((g) => g.key !== 'pruefung')]
    : GROUPS;

  for (const group of order) {
    const specs = visible.filter((f) => f.group === group.key);
    const isObjekt = group.key === 'objekt';
    const isSzenarien = group.key === 'szenarien';
    if (specs.length === 0 && !isObjekt && !isSzenarien) continue;

    const { details, body } = groupBody(group);
    if (isObjekt) {
      addWidget(body, textRow('Objektname', 'name', 200));
      addWidget(body, textRow('Adresse', 'address', 200));
      addWidget(body, noteRow());
    }
    for (const spec of specs) {
      addWidget(body, spec.unit === 'bool' ? switchRow(spec.key)
        : spec.unit === 'choice' ? choiceRow(spec.key)
          : numberRow(spec.key));
      // Richtpreis-Block direkt nach dem Verkaufspreis je m² (m²-Verkaufsgrenze).
      if (spec.key === 'maxSalePricePerSqm') addWidget(body, createPriceBox(ctx));
    }
    if (isSzenarien) {
      scenarioBox = el('div', 'scen');
      body.append(scenarioBox);
    }
    formEl.append(details);
  }

  if (focused.startsWith('switch:') || focused.startsWith('std:') || focused.startsWith('choice:')) {
    formEl.querySelector(`[data-focus-key="${focused}"]`)?.focus();
  }
}

function renderScenarios() {
  if (!scenarioBox) return;
  const rows = presentScenarios(session);
  const withOffer = session.mode === 'check' && rows.some((r) => r.ampel !== null);
  const table = el('table', 'scen-table');
  const thead = el('thead');
  const headRow = el('tr');
  const heads = ['Szenario', withOffer ? 'Marge' : 'Wert', withOffer ? 'Gewinn' : 'Abweichung'];
  if (withOffer) heads.push('Ampel');
  for (const text of heads) headRow.append(el('th', null, text));
  thead.append(headRow);
  table.append(thead);

  const tbody = el('tbody');
  for (const row of rows) {
    const tr = el('tr');
    tr.append(el('td', 'scen-label', row.label));
    tr.append(el('td', 'num', row.value));
    tr.append(el('td', 'num', row.delta));
    if (withOffer) {
      const td = el('td', 'scen-ampel');
      td.append(el('span', `dot dot-${row.ampel}`), el('span', null, AMPEL_TEXT[row.ampel] ?? ''));
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(tbody);
  scenarioBox.replaceChildren(table);
}

// MARK: - Ergebniskarte

function cell(caption, value, sub) {
  const box = el('div', 'cell');
  box.append(el('span', 'cap', caption), el('span', 'fig fit', value));
  if (sub) box.append(el('span', 'sub', sub));
  return box;
}

/** Ampelpunkt der Ergebniskarte. Für Screenreader verborgen; der Ampelstand steht als aria-label am Container. */
function ampelDot(r) {
  const dot = el('span', `dot dot-${r.ampel}`);
  dot.setAttribute('aria-hidden', 'true');
  return dot;
}

/** Beschriftung mit Ampelpunkt davor. */
function ampelCap(caption, r) {
  const cap = el('span', 'cap');
  cap.append(ampelDot(r), caption);
  return cap;
}

/** Hinweise stehen außerhalb der Karte, in #result-notes. */
function renderNotes(r) {
  const box = $('result-notes');
  if (r.notes.length === 0) {
    box.replaceChildren();
    box.hidden = true;
    return;
  }
  const list = el('ul', 'notes');
  r.notes.forEach((note, i) => {
    const item = el('li', 'notes-item');
    item.append(el('span', null, note));
    const help = r.noteHelp[i];
    if (help) {
      const pair = helpPair(`note:${i}`, 'Erklärung zum Hinweis', help);
      item.append(pair.button, pair.box);
    }
    list.append(item);
  });
  box.replaceChildren(list);
  box.hidden = false;
}

// MARK: - Zielmarge-Auswahl (Ergebniskarte)

/** Feste Auswahl der Zielmarge in Prozent. Die Auswahl „custom“ steht für „Eigener Wert“ mit Zahlenfeld. */
const MARGIN_PRESETS = Object.freeze([20, 15]);

/**
 * Zielmarge-Auswahl für die Ergebniskarte: Menü (20 %, 15 %, Eigener Wert). Bei „Eigener Wert“ erscheint ein Zahlenfeld.
 * Übernommen wird über setInput und commit, also denselben Weg wie das Feld „Zielmarge“ unten. Das Zahlenfeld übernimmt
 * beim Verlassen (blur) oder Enter, nicht bei input, damit der Fokus beim Tippen bleibt.
 */
function marginPicker() {
  const wrap = el('div', 'margin-pick');

  const select = el('select', 'margin-select');
  select.dataset.focusKey = 'margin:select';
  select.setAttribute('aria-label', 'Zielmarge');
  for (const [value, text] of [['20', '20 %'], ['15', '15 %'], ['custom', 'Eigener Wert']]) {
    const option = el('option', null, text);
    option.value = value;
    select.append(option);
  }

  const input = el('input', 'margin-custom');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.enterKeyHint = 'done';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.dataset.focusKey = 'margin:custom';
  input.setAttribute('aria-label', 'Eigene Zielmarge in Prozent');
  const unit = el('span', 'margin-unit', '%');
  wrap.append(select, input, unit);

  /** Zeigt Auswahl und Zahlenfeld zum aktuellen Wert der Zielmarge. */
  const restore = () => {
    const current = session.calc.inputs.targetMargin;
    const preset = MARGIN_PRESETS.includes(current);
    select.value = preset ? String(current) : 'custom';
    input.hidden = preset;
    unit.hidden = preset;
    input.value = Fmt.editingNumber(current);
  };
  restore();

  /** Übernimmt einen Wert über setInput und commit. Gleicher Wert wie bisher: nichts. Liefert true bei Übernahme. */
  const apply = (value) => {
    if (value === session.calc.inputs.targetMargin) return false;
    commit(setInput(session, 'targetMargin', value));
    return true;
  };

  select.addEventListener('change', () => {
    if (select.value === 'custom') {
      // Nur das Zahlenfeld öffnen; der Wert wird erst mit dem Zahlenfeld übernommen.
      input.hidden = false;
      unit.hidden = false;
      input.value = Fmt.editingNumber(session.calc.inputs.targetMargin);
      input.focus();
      input.select();
      return;
    }
    apply(Number(select.value));
  });

  // Ungültige Eingabe oder unveränderter Wert: alter Wert bleibt, die Auswahl zeigt ihn wieder an.
  const finish = () => {
    const parsed = parseNumber(input.value);
    if (parsed === null || !apply(parsed)) restore();
  };
  input.addEventListener('blur', finish);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      input.blur();
    }
  });

  return wrap;
}

/** Ansicht „Maximum ermitteln“ (auch Modus Angebot ohne Angebotspreis): Max. Einkaufspreis und Gewinn nebeneinander (schmal untereinander). */
function maxView(r, kind) {
  const hero = el('div', 'hero hero-pair');
  const maximum = el('div', 'hero-col');
  maximum.append(
    el('span', 'cap', 'Max. Einkaufspreis'),
    el('span', 'hero-fig fit', r.maxPrice),
    el('span', 'sub', r.maxPricePerSqm),
  );
  const gewinn = el('div', 'hero-col');
  gewinn.append(el('span', 'cap', 'Gewinn'), el('span', 'hero-fig fit', r.profit), el('span', 'sub', r.profitPerSqm));
  hero.append(maximum, gewinn);

  // Am Maximum ist die Marge gleich der Zielmarge: die Zelle zeigt deshalb das Menü statt der Zahl.
  const marge = el('div', 'cell');
  marge.append(ampelCap('Marge', r), marginPicker());
  marge.setAttribute('aria-label', `Marge, Ampel ${r.ampelLabel}`);

  const cells = el('div', 'cells');
  cells.append(cell('Verkaufspreis', r.salePrice, r.salePricePerSqm));
  if (kind !== 'en') cells.append(cell('Rendite Käufer', r.buyerYield));
  cells.append(marge, cell('GIK', r.gik, r.gikPerSqm));
  return [hero, cells];
}

/**
 * Ansicht „Angebot prüfen“ mit Angebotspreis. Kopf links Angebotspreis, rechts Gewinn beim Angebot (mit Ampel, Marge
 * und Gewinn je m² darunter). Zellen: Verkaufspreis, Rendite Käufer (bei Eigennutzer leer), Zielmarge, nötiger
 * Verkaufspreis für die Zielmarge, GIK.
 */
function offerView(r, kind) {
  const hero = el('div', 'hero hero-pair');
  const preis = el('div', 'hero-col');
  preis.append(
    el('span', 'cap', 'Angebotspreis'),
    el('span', 'hero-fig fit', r.offer.price),
    el('span', 'sub', r.offer.pricePerSqm),
  );
  const gewinn = el('div', 'hero-col');
  const gewinnSub = el('span', 'sub');
  gewinnSub.append(ampelDot(r), el('span', 'sub-strong', r.margin), ` · ${r.profitPerSqm}`);
  gewinn.append(el('span', 'cap', 'Gewinn beim Angebot'), el('span', 'hero-fig fit', r.profit), gewinnSub);
  gewinn.setAttribute('aria-label', `Gewinn beim Angebot, Marge ${r.margin}, Ampel ${r.ampelLabel}`);
  hero.append(preis, gewinn);

  const zielmarge = el('div', 'cell');
  zielmarge.append(el('span', 'cap', 'Zielmarge'), marginPicker());

  // Bei Eigennutzer keine Rendite des Käufers: eine leere Zelle hält die Zeilen an ihrem Platz.
  let rendite;
  if (kind === 'en') {
    rendite = el('div', 'cell');
    rendite.setAttribute('aria-hidden', 'true');
  } else {
    rendite = cell('Rendite Käufer', r.buyerYield);
  }

  const cells = el('div', 'cells');
  cells.append(
    cell('Verkaufspreis', r.salePrice, r.salePricePerSqm),
    rendite,
    zielmarge,
    cell(REQUIRED_SALE_LABEL, r.offer.requiredSalePrice, r.offer.requiredSalePricePerSqm),
    cell('GIK', r.gik, r.gikPerSqm),
  );
  return [hero, cells];
}

function renderResult() {
  const r = presentResult(session);
  const card = $('result');
  card.dataset.ampel = r.ampel;
  const body = $('result-body');
  // Fokus im Zielmarge-Menü (nur die Auswahl) über das Neuzeichnen der Karte hinweg behalten. Das Zahlenfeld
  // „Eigener Wert“ übernimmt beim Verlassen (Enter, Tab, Tippen daneben); dort darf der Fokus nicht zurückspringen.
  const focused = document.activeElement?.dataset?.focusKey ?? '';
  const nodes = r.mode === 'check' && r.offer
    ? offerView(r, session.calc.kind)
    : maxView(r, session.calc.kind);
  body.replaceChildren(...nodes);
  if (focused === 'margin:select') body.querySelector('[data-focus-key="margin:select"]')?.focus();
  renderNotes(r);
}

// MARK: - Schalter oben (Art und Modus)

function renderSegments() {
  const kind = session.calc.kind;
  const group = kind === 'vermietet' ? 'vermietet' : kind === 'wg' ? 'wg' : 'leer';
  const quick = isQuickieActive();
  for (const btn of $('seg-kind').querySelectorAll('button')) {
    // Im Quickie ist nur der Knopf „Quickie“ gedrückt.
    const pressed = quick ? btn.dataset.kind === 'quickie' : btn.dataset.kind === group;
    btn.setAttribute('aria-pressed', String(pressed));
  }
  $('seg-sub').hidden = quick || group !== 'leer';
  for (const btn of $('seg-sub').querySelectorAll('button')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.kind === kind));
  }
  for (const btn of $('seg-mode').querySelectorAll('button')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.mode === session.mode));
  }
  for (const id of ['seg-kind', 'seg-sub', 'seg-mode']) syncSeg($(id));
}

function bindSegments() {
  for (const btn of $('seg-kind').querySelectorAll('button')) {
    btn.addEventListener('click', () => {
      // Quickie ist nur ein Oberflächenzustand: keine Art, keine Sitzungsänderung.
      if (btn.dataset.kind === 'quickie') {
        if (!isQuickieActive()) withPageTransition(btn, () => {
          setQuickieActive(true);
          render();
        });
        return;
      }
      // „Leerstehend“ wählt Kapitalanleger; die Unterart wird danach über den zweiten Umschalter gesetzt.
      const target = btn.dataset.kind === 'leer' ? 'kap' : btn.dataset.kind;
      const wasQuickie = isQuickieActive();
      // Schon aktiver Knopf: nichts, keine Transition.
      if (target === session.calc.kind && !wasQuickie) return;
      withPageTransition(btn, () => {
        setQuickieActive(false);
        if (target !== session.calc.kind) commit(switchKind(session, target));
        else if (wasQuickie) render();
      });
    });
  }
  for (const btn of $('seg-sub').querySelectorAll('button')) {
    btn.addEventListener('click', () => {
      if (btn.dataset.kind === session.calc.kind) return;
      withPageTransition(btn, () => commit(switchKind(session, btn.dataset.kind)));
    });
  }
  for (const btn of $('seg-mode').querySelectorAll('button')) {
    btn.addEventListener('click', () => {
      if (btn.dataset.mode === session.mode) return;
      withPageTransition(btn, () => commit(setMode(session, btn.dataset.mode)));
    });
  }
}

// MARK: - Zeichnen

function fitAll() {
  for (const node of document.querySelectorAll('.fit')) fitText(node);
}

/** Im Quickie ausblenden: Unterart, Modus, Aktionen, Speicherzustand und der Rechner selbst. */
function setQuickieLayout(quick) {
  if (quick) $('seg-sub').hidden = true;
  $('seg-mode').hidden = quick;
  $('actions').hidden = quick;
  $('save-state').hidden = quick;
  document.querySelector('#view-rechner .split').hidden = quick;
  $('quickie').hidden = !quick;
}

function render() {
  const quick = isQuickieActive();
  // Wechsel der Art: Markierungen und Meldung des Exposé-Blocks gelten nicht mehr.
  if (marksKind !== null && session.calc.kind !== marksKind) {
    marks.clear();
    marksKind = null;
    exposeRechner.leeren();
  }
  const key = formKeyOf(session);
  if (key !== formKey) {
    formKey = key;
    buildForm();
  }
  renderSegments();
  setQuickieLayout(quick);
  syncSegs();
  if (quick) {
    renderQuickie();
  } else {
    renderResult();
    for (const widget of widgets) widget.update(session);
    renderScenarios();
  }
  updateActions();
  fitAll();
}

// MARK: - Bereiche

let currentView = null;
let tabIndTimer = 0;

/**
 * Markierung des aktiven Reiters (span.tab-ind in der Leiste) ausrichten. instant: ohne Gleitbewegung.
 * Beim Wechsel zuerst die Strecke beider Reiter überspannen, nach 180 ms auf den Zielreiter gleiten.
 */
function syncTabInd(instant = false) {
  const nav = document.querySelector('.tabbar');
  const ind = nav?.querySelector(':scope > .tab-ind');
  const btn = nav?.querySelector('.tab[aria-current="page"]');
  if (!ind || !btn || nav.clientWidth === 0) return;
  clearTimeout(tabIndTimer);
  const width = nav.clientWidth;
  const left = btn.offsetLeft;
  const right = width - (left + btn.offsetWidth);
  const place = (l, r) => {
    ind.style.left = `${l}px`;
    ind.style.right = `${r}px`;
  };
  if (instant || reducedMotion() || !ind.hasAttribute('data-ready')) {
    ind.style.transition = 'none';
    place(left, right);
    void ind.offsetWidth; // Position ohne Übergang übernehmen, dann Übergänge wieder zulassen
    ind.style.transition = '';
    ind.dataset.ready = '1';
    return;
  }
  const oldLeft = ind.offsetLeft;
  const oldRight = width - (oldLeft + ind.offsetWidth);
  if (oldLeft === left && oldRight === right) return;
  place(Math.min(oldLeft, left), Math.min(oldRight, right));
  tabIndTimer = setTimeout(() => place(left, right), 180);
}

/**
 * Änderung mit Seitenübergang. Die neue Ansicht wächst vom Mittelpunkt des Auslösers (originEl) aus.
 * Ohne reduzierte Bewegung und mit View-Transitions-API; sonst update() direkt.
 */
function withPageTransition(originEl, update) {
  if (!originEl || reducedMotion() || typeof document.startViewTransition !== 'function') {
    update();
    return;
  }
  const r = originEl.getBoundingClientRect();
  document.documentElement.style.setProperty('--vt-x', `${r.left + r.width / 2}px`);
  document.documentElement.style.setProperty('--vt-y', `${r.top + r.height / 2}px`);
  document.startViewTransition(update);
}

/**
 * Bereich anzeigen. Rechner, Objekte und Einstellungen werden beim Anzeigen frisch gezeichnet.
 * Echter Wechsel: Übergang vom angetippten Reiter (fromTab) aus.
 */
function showView(name, fromTab = null) {
  const first = currentView === null;
  const changed = name !== currentView;
  const apply = () => {
    currentView = name;
    for (const view of VIEWS) $(`view-${view}`).hidden = view !== name;
    for (const btn of document.querySelectorAll('.tabbar [data-view]')) {
      if (btn.dataset.view === name) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    }
    if (name === 'rechner') render();
    if (name === 'objekte') renderObjects();
    if (name === 'einstellungen') renderSettings();
    window.scrollTo(0, 0);
    syncTabInd(first || !changed);
  };
  if (first || !changed) apply();
  else withPageTransition(fromTab, apply);
}

function init() {
  bindSegments();
  initQuickie();
  $('expose-rechner').append(exposeRechner.node);
  initDialogs();
  initObjects(ctx);
  initSettings(ctx);
  initActions(ctx);
  for (const btn of document.querySelectorAll('.tabbar [data-view]')) {
    btn.addEventListener('click', () => showView(btn.dataset.view, btn));
  }

  formEl.addEventListener('pointerdown', tapOutsideBlurs);
  installScrollKeeper();
  installRubberBand();
  window.addEventListener('resize', () => {
    for (const pill of document.querySelectorAll('.pill')) fitPill(pill);
    fitAll();
    syncTabInd(true);
  });

  showView('rechner');
  checkIncomingLink();
  window.addEventListener('hashchange', checkIncomingLink);
}

init();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // Neue Version: Der neue Service Worker übernimmt (skipWaiting, clients.claim), dann einmal neu laden.
    // Beim allerersten Installieren gab es noch keinen Controller: dann nicht neu laden.
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      reloading = true;
      // Offene Eingabe vorher übernehmen (blur löst die Übernahme und das Speichern aus).
      document.activeElement?.blur?.();
      location.reload();
    });
    try {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .then((registration) => {
          // Beim Zurückholen in den Vordergrund nach einer neuen Version fragen (offline: still nichts).
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') registration.update().catch(() => {});
          });
        })
        .catch(() => {
          // Ohne Service Worker funktioniert die App weiterhin online.
        });
    } catch {
      // Registrierung nicht möglich: die App läuft ohne Offline-Nutzung weiter.
    }
  });
}

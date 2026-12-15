// Testseite „Verkauf & Ankauf“: Verkauf an Kapitalanleger und Ankauf (Fix & Flip) auf einer Seite.
// Gerechnet wird ausschließlich mit compute('kap', inputs) aus calc.js. Keine eigene Formel.
import { compute, LIMIT, AMPEL } from '../calc.js';
import { Fmt, fieldDisplay, parseNumber } from '../format.js';
import { FIELDS, fieldsFor, factoryDefaultFor, clampField } from '../fields.js';

const KIND = 'kap';
const STORAGE_KEY = 'iqc2_test_verkauf_ankauf';

// Startwerte dieser Seite über dem Werksstandard der Art „kap“.
const START_OVERRIDES = {
  livingArea: 43,
  rentPerSqm: 13,
  minYield: 5.2,
  maxSalePricePerSqm: 0,
  targetMargin: 20,
  renovationCosts: 12000,
  otherCosts: 12000,
};

function startInputs() {
  const out = {};
  for (const f of fieldsFor(KIND)) out[f.key] = factoryDefaultFor(f.key, KIND);
  return { ...out, ...START_OVERRIDES };
}

// Felder, die diese Seite bearbeitet und speichert.
const EDIT_KEYS = [
  'livingArea', 'rentPerSqm', 'minYield', 'maxSalePricePerSqm',
  'targetMargin', 'renovationCosts', 'otherCosts', 'brokerPercent', 'transferTaxPercent', 'notaryPercent',
  'durationMonths', 'loanPercent', 'interestPercent', 'processingFeePercent', 'hausgeld', 'heatingCosts', 'salesCommissionPercent',
];

// Reglerbereiche (Anzeige). Freie Eingabe darf darüber hinausgehen, begrenzt nur durch FIELDS (clampField).
const ROWS = {
  livingArea: { label: 'Wohnfläche', min: 10, max: 200, step: 1 },
  rentPerSqm: { label: 'Kaltmiete je m²', min: 4, max: 25, step: 0.1 },
  minYield: { label: 'Rendite des Käufers', min: 3, max: 10, step: 0.1 },
  maxSalePricePerSqm: { label: 'Max. Verkaufspreis je m²', min: 0, max: 6000, step: 50 },
  targetMargin: { label: 'Zielmarge auf GIK', min: 0, max: 50, step: 0.5 },
  renovationCosts: { label: 'Sanierungskosten', min: 0, max: 100000, step: 500 },
  otherCosts: { label: 'Sonstige Kosten', min: 0, max: 50000, step: 500 },
  brokerPercent: { label: 'Makler', min: 0, max: 10, step: 0.01 },
  transferTaxPercent: { label: 'Grunderwerbsteuer', min: 0, max: 10, step: 0.1 },
  notaryPercent: { label: 'Notar und Grundbuch', min: 0, max: 5, step: 0.01 },
  durationMonths: { label: 'Projektlaufzeit', min: 1, max: 60, step: 1 },
  loanPercent: { label: 'Finanzierung, Anteil am Ankaufspreis', min: 0, max: 200, step: 1 },
  interestPercent: { label: 'Zinsen p. a.', min: 0, max: 15, step: 0.1 },
  processingFeePercent: { label: 'Bearbeitungsgebühr', min: 0, max: 5, step: 0.1 },
  hausgeld: { label: 'Hausgeld p. M.', min: 0, max: 2000, step: 10 },
  heatingCosts: { label: 'Strom und Heizung p. M.', min: 0, max: 1000, step: 10 },
  salesCommissionPercent: { label: 'Vertriebsprovision', min: 0, max: 20, step: 0.5 },
};

// MARK: - Zustand und Speicher

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
let inputs = startInputs();
let offerPrice = null;
let knkOpen = false;

function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return;
    const data = JSON.parse(raw);
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return;
    for (const key of EDIT_KEYS) {
      if (Object.hasOwn(data, key) && isNum(data[key])) inputs[key] = clampField(key, data[key]);
    }
    knkOpen = data.knkOpen === true;
    if (isNum(data.offerPrice) && data.offerPrice > 0) offerPrice = clampField('offerPrice', data.offerPrice);
  } catch {
    // Speicher nicht lesbar oder Inhalt ungültig: Startwerte bleiben.
  }
}

function saveState() {
  try {
    const data = {};
    for (const key of EDIT_KEYS) data[key] = inputs[key];
    data.offerPrice = offerPrice;
    data.knkOpen = knkOpen;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Speichern nicht möglich (z. B. privater Modus): Seite funktioniert weiter.
  }
}

function clearState() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignorieren
  }
}

// MARK: - DOM-Helfer

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setHint(node, text) {
  node.textContent = text || '';
  node.hidden = !text;
}

function fraction(value, min, max) {
  const span = max - min;
  return span > 0 ? Math.min(Math.max((value - min) / span, 0), 1) : 0;
}

/** Zahlenfeld mit Bearbeitungsmodus wie in der App. Übernahme bei Verlassen oder Enter, ungültig → alter Wert. */
function makePill(label, { getValue, display, onCommit, placeholder }) {
  const pill = el('input', 'pill');
  pill.type = 'text';
  pill.inputMode = 'decimal';
  pill.enterKeyHint = 'done';
  pill.autocomplete = 'off';
  pill.spellcheck = false;
  pill.setAttribute('aria-label', label);
  if (placeholder) pill.placeholder = placeholder;
  let editStart = null;
  pill.addEventListener('focus', () => {
    const v = getValue();
    editStart = v === null ? '' : Fmt.editingNumber(v);
    pill.value = editStart;
    pill.select();
  });
  pill.addEventListener('blur', () => {
    const start = editStart;
    editStart = null;
    if (start !== null && pill.value !== start) {
      const text = pill.value.trim();
      if (text === '' && placeholder) {
        onCommit(null);
        return;
      }
      const parsed = parseNumber(text);
      if (parsed !== null && onCommit(parsed) !== false) return;
    }
    pill.value = display(getValue());
  });
  pill.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      pill.blur();
    }
  });
  const update = () => {
    if (document.activeElement !== pill) pill.value = display(getValue());
  };
  return { pill, update };
}

// MARK: - Reglerzeilen

const updaters = [];
let lastResult = null;

function setInput(key, value) {
  inputs[key] = clampField(key, value);
  refresh();
}

function sliderRow(key, hintFn) {
  const cfg = ROWS[key];
  const spec = FIELDS[key];
  const root = el('div', 'row');
  const head = el('div', 'row-head');
  const labelWrap = el('div', 'label-wrap');
  labelWrap.append(el('span', 'label', cfg.label));
  const { pill, update: updatePill } = makePill(cfg.label, {
    getValue: () => inputs[key],
    display: (v) => fieldDisplay(spec, v),
    onCommit: (v) => setInput(key, v),
  });
  head.append(labelWrap, pill);

  const slider = el('input', 'slider');
  slider.type = 'range';
  slider.min = String(cfg.min);
  slider.max = String(cfg.max);
  slider.step = String(cfg.step);
  slider.setAttribute('aria-label', cfg.label);
  slider.addEventListener('input', () => setInput(key, Number(slider.value)));

  const hint = el('div', 'hint');
  root.append(head, slider, hint);

  updaters.push(() => {
    updatePill();
    slider.value = String(inputs[key]);
    slider.style.setProperty('--pos', `${fraction(inputs[key], cfg.min, cfg.max) * 100}%`);
    setHint(hint, hintFn ? hintFn(inputs[key]) : '');
  });
  return root;
}

/** Zweites, verbundenes Feld „Kaltmiete p. M.“: Eingabe setzt Miete je m² = Miete ÷ Fläche (ungerundet). */
function monthlyRentRow() {
  const label = 'Kaltmiete p. M.';
  const root = el('div', 'row');
  const head = el('div', 'row-head');
  const labelWrap = el('div', 'label-wrap');
  labelWrap.append(el('span', 'label', label));
  const { pill, update } = makePill(label, {
    getValue: () => inputs.livingArea * inputs.rentPerSqm,
    display: (v) => Fmt.euro(v),
    onCommit: (v) => {
      if (!(inputs.livingArea > 0)) return false;
      setInput('rentPerSqm', v / inputs.livingArea);
      return true;
    },
  });
  head.append(labelWrap, pill);
  const hint = el('div', 'hint');
  root.append(head, hint);
  updaters.push(() => {
    update();
    setHint(hint, 'Wohnfläche × Kaltmiete je m². Eine Änderung hier setzt die Miete je m².');
  });
  return root;
}

function offerRow() {
  const label = 'Angebotspreis des Verkäufers';
  const root = el('div', 'row');
  const head = el('div', 'row-head');
  const labelWrap = el('div', 'label-wrap');
  labelWrap.append(el('span', 'label', label));
  const { pill, update } = makePill(label, {
    getValue: () => offerPrice,
    display: (v) => (v === null ? '' : fieldDisplay(FIELDS.offerPrice, v)),
    placeholder: '… €',
    onCommit: (v) => {
      offerPrice = v === null || v <= 0 ? null : clampField('offerPrice', v);
      refresh();
      return true;
    },
  });
  head.append(labelWrap, pill);
  const hint = el('div', 'hint');
  hint.textContent = 'Optional. Leer lassen, wenn kein Angebot vorliegt.';
  root.append(head, hint);
  updaters.push(update);
  return root;
}

// MARK: - Ergebnisdarstellung

const noPurchase = (r) => !(r.isPurchasePossible && typeof r.maxPurchasePrice === 'number' && r.maxPurchasePrice > 0);
const AMPEL_TEXT = { [AMPEL.GREEN]: 'Grün', [AMPEL.YELLOW]: 'Gelb', [AMPEL.RED]: 'Rot' };

function cell(cap, fig, sub, ampel) {
  const box = el('div', 'cell');
  const capNode = el('span', 'cap');
  if (ampel) {
    const dot = el('span', `dot dot-${ampel}`);
    dot.setAttribute('aria-hidden', 'true');
    capNode.append(dot);
  }
  capNode.append(document.createTextNode(cap));
  box.append(capNode, el('span', 'fig', fig));
  if (sub) box.append(el('span', 'sub', sub));
  return box;
}

function renderCard(r) {
  const none = noPurchase(r);
  const card = document.getElementById('result');
  card.dataset.ampel = none ? AMPEL.RED : r.ampel;
  const hero = el('div', 'hero hero-pair');
  const saleCol = el('div', 'hero-col');
  saleCol.append(
    el('span', 'cap', 'Verkaufspreis'),
    el('span', 'hero-fig va-sale', Fmt.euro(r.salePrice)),
    el('span', 'sub', r.salePrice === null ? 'nicht ermittelbar' : Fmt.perSqm(r.salePricePerSqm)),
  );
  const buyCol = el('div', 'hero-col');
  buyCol.append(
    el('span', 'cap', 'Möglicher Ankaufspreis'),
    el('span', 'hero-fig va-buy', none ? '–' : Fmt.euro(r.maxPurchasePrice)),
    el('span', 'sub', none ? 'Zu diesen Werten ist kein Ankauf möglich.' : Fmt.perSqm(r.maxPurchasePricePerSqm)),
  );
  hero.append(saleCol, buyCol);
  const cells = el('div', 'cells va-cells');
  cells.append(
    cell('Gewinn', none ? '–' : Fmt.euro(r.profit), none ? '' : 'bei Zielmarge'),
    cell('GIK', none ? '–' : Fmt.euro(r.totalInvestment), none ? '' : Fmt.perSqm(r.totalInvestmentPerSqm)),
    cell('Marge', none ? '–' : Fmt.percent(r.marginPercent), none ? '' : 'auf GIK', none ? '' : r.ampel),
  );
  document.getElementById('result-body').replaceChildren(hero, cells);
}

function renderSaleBox(r) {
  const box = document.getElementById('sale-box');
  const lines = [];
  const strong = (label, value) => {
    const p = el('p');
    p.append(el('strong', '', label), document.createTextNode(` ${value}`));
    return p;
  };
  if (r.salePrice === null) {
    lines.push(el('p', 'va-warn', 'Kein Verkaufspreis ermittelbar: Es gibt weder eine Rendite-Grenze noch eine m²-Grenze.'));
  } else {
    lines.push(strong('Verkaufspreis:', `${Fmt.euro(r.salePrice)} (${Fmt.perSqm(r.salePricePerSqm)})`));
    let limitText = '';
    if (r.limit === LIMIT.YIELD) limitText = `Die Rendite des Käufers (${Fmt.fieldNumber(inputs.minYield, 1)} %) begrenzt den Preis.`;
    else if (r.limit === LIMIT.CAP) limitText = 'Die Grenze je m² begrenzt den Preis.';
    else if (r.limit === LIMIT.BOTH) limitText = 'Rendite-Grenze und m²-Grenze sind gleich hoch.';
    lines.push(el('p', '', limitText));
  }
  lines.push(el('p', '', `Rendite-Grenze: ${Fmt.euro(r.yieldLimit)} · m²-Grenze: ${r.capLimit === null ? 'keine' : Fmt.euro(r.capLimit)}`));
  if (r.capMissing) {
    lines.push(el('p', 'va-warn', 'Ohne Grenze je m² kann der Verkaufspreis über dem Marktpreis liegen.'));
  }
  box.replaceChildren(...lines);
}

function renderKnk(r) {
  const none = noPurchase(r);
  const text = `Die Summe der drei Sätze (${Fmt.percent(r.knkSumPercent)}) wird auf volle Prozent aufgerundet. Wirksam: ${Fmt.fieldNumber(r.knkPercent, 0)}\u00a0%`
    + (none || r.closingCosts === null ? '.' : `, das sind ${Fmt.euro(r.closingCosts)} beim möglichen Ankaufspreis.`);
  document.getElementById('knk-box').replaceChildren(el('p', '', text));
  document.getElementById('knk-sum').textContent = `Eingerechnet: ${Fmt.fieldNumber(r.knkPercent, 0)}\u00a0%`
    + (none || r.closingCosts === null ? '' : ` = ${Fmt.euro(r.closingCosts)}`);
}

function renderFinSum(r) {
  const none = noPurchase(r);
  const node = document.getElementById('fin-sum');
  if (none || r.financingCosts === null) {
    node.textContent = 'Eingerechnet: Finanzierung und Haltekosten';
    return;
  }
  node.textContent = `Eingerechnet: ${Fmt.euro(r.financingCosts + r.holdingCosts)} (Finanzierung ${Fmt.euro(r.financingCosts)} + Haltekosten ${Fmt.euro(r.holdingCosts)})`;
}

function qrow(label, value, extraClass) {
  const row = el('div', extraClass ? `q-row ${extraClass}` : 'q-row');
  row.append(el('span', '', label), el('span', '', value));
  return row;
}

function renderPath(r) {
  const box = document.getElementById('path');
  if (noPurchase(r) || r.salePrice === null) {
    box.replaceChildren(el('p', 'va-warn', r.salePrice === null ? 'Ohne Verkaufspreis gibt es keinen Rechenweg.' : 'Zu diesen Werten ist kein Ankauf möglich.'));
    box.firstChild.style.margin = '10px 0';
    return;
  }
  const minus = (v) => Fmt.currency(-v);
  const rows = [qrow('Verkaufspreis', Fmt.currency(r.salePrice))];
  if (r.salesCommission > 0) rows.push(qrow('Vertriebsprovision', minus(r.salesCommission)));
  rows.push(
    qrow('Gewinn bei Zielmarge', minus(r.profit)),
    qrow('Sanierung', minus(r.renovationTotal)),
    qrow('Sonstige Kosten', minus(r.otherCosts)),
    qrow('Haltekosten', minus(r.holdingCosts)),
    qrow('Finanzierung', minus(r.financingCosts)),
    qrow('Kaufnebenkosten', minus(r.closingCosts)),
    qrow('= Möglicher Ankaufspreis (abgerundet)', Fmt.euro(r.maxPurchasePrice), 'va-total'),
  );
  box.replaceChildren(...rows);
}

function renderOffer(r) {
  const box = document.getElementById('offer-box');
  const o = r.offer;
  if (!o) {
    box.hidden = true;
    box.replaceChildren();
    return;
  }
  box.hidden = false;
  const ampel = el('span', 'va-ampel');
  const dot = el('span', `dot dot-${o.ampel}`);
  dot.setAttribute('aria-hidden', 'true');
  ampel.append(dot, document.createTextNode(AMPEL_TEXT[o.ampel]));
  const ampelRow = el('div', 'q-row');
  ampelRow.append(el('span', '', 'Ampel'), ampel);
  let distance = '–';
  if (!noPurchase(r) && typeof o.deltaToMax === 'number') {
    const d = o.deltaToMax;
    distance = Math.abs(d) < 0.5 ? 'gleich hoch' : `${Fmt.euro(Math.abs(d))} ${d > 0 ? 'über' : 'unter'} dem Maximum`;
  }
  box.replaceChildren(
    qrow('Gesamtkosten (GIK)', o.totalInvestment === null ? '–' : Fmt.euro(o.totalInvestment)),
    qrow('Gewinn', o.profit === null ? '–' : Fmt.euro(o.profit)),
    qrow('Marge auf GIK', o.marginPercent === null ? '–' : Fmt.percent(o.marginPercent)),
    qrow('Abstand zum möglichen Ankaufspreis', distance),
    ampelRow,
  );
}

// MARK: - Aufbau und Aktualisierung

function refresh() {
  const effective = { ...inputs, offerPrice };
  lastResult = compute(KIND, effective);
  saveState();
  for (const update of updaters) update();
  renderCard(lastResult);
  renderSaleBox(lastResult);
  renderKnk(lastResult);
  renderFinSum(lastResult);
  renderPath(lastResult);
  renderOffer(lastResult);
}

function build() {
  const verkauf = document.getElementById('sec-verkauf');
  verkauf.append(
    sliderRow('maxSalePricePerSqm', (v) => (v === 0 ? '0 = ohne Grenze.' : '')),
    sliderRow('livingArea'),
    sliderRow('rentPerSqm'),
    monthlyRentRow(),
    sliderRow('minYield'),
    sliderRow('salesCommissionPercent', () => (lastResult && lastResult.salesCommission !== null
      ? `Vom Verkaufspreis: ${Fmt.euro(lastResult.salesCommission)}. Mindert den möglichen Ankaufspreis.`
      : 'Anteil am Verkaufspreis.')),
  );
  const ankauf = document.getElementById('sec-ankauf');
  ankauf.append(
    sliderRow('targetMargin', () => 'GIK = Gesamtkosten des Projekts (Ankauf, Nebenkosten, Sanierung, Finanzierung, Haltekosten).'),
    sliderRow('renovationCosts'),
    sliderRow('otherCosts'),
  );
  // Kaufnebenkosten ein- und ausblendbar. Rechnen immer mit, der Zustand wird gemerkt.
  const knkGroup = document.getElementById('knk-group');
  knkGroup.open = knkOpen;
  knkGroup.addEventListener('toggle', () => {
    knkOpen = knkGroup.open;
    saveState();
  });
  document.getElementById('sec-knk').append(
    sliderRow('brokerPercent'),
    sliderRow('transferTaxPercent'),
    sliderRow('notaryPercent'),
  );
  const fin = document.getElementById('sec-fin');
  for (const key of ['durationMonths', 'loanPercent', 'interestPercent', 'processingFeePercent', 'hausgeld', 'heatingCosts']) {
    fin.append(sliderRow(key));
  }
  document.getElementById('sec-offer').append(offerRow());

  document.getElementById('btn-reset').addEventListener('click', () => {
    inputs = startInputs();
    offerPrice = null;
    clearState();
    refresh();
    // Zurücksetzen speichert die Startwerte erneut; der Schlüssel enthält danach nur Startwerte.
  });
}

loadState();
build();
refresh();

const $ = id => document.getElementById(id);

const STORAGE_KEY = 'art-gallery-invoice-v1';
const COUNT_KEY = 'art-gallery-invoice-count';
const UNDO_INVOICE_KEY = 'art-gallery-invoice-new-backup';
const HISTORY_KEY = 'art-gallery-invoice-history-v1';

const DEFAULT_LOGO = 'logo.avif';
const DEFAULT_SIGNATURE = 'assets/signature.png';

const defaultItems = [
  ['Requirement gathering', 'Scope and feature discussion', 1800, 2],
  ['Website design', 'UI/UX design (1 day)', 1800, 8],
  ['Website development', 'Development, database connection and payment setup (3 days)', 1800, 24],
  ['QR payment security', 'Tamper detection, automatic hiding and email alert (1 day)', 1800, 8],
  ['Website testing', 'Testing and fixes (1 day)', 1800, 8],
  ['Hosting and database', 'Free tier', 0, 1],
  ['Domain', 'Domain registration', 8000, 1]
];

const DEFAULT_SECTIONS = {
  logo: true,
  validUntil: true,
  project: true,
  payment: true,
  terms: true,
  signature: true,
  footer: true
};

const fields = [...document.querySelectorAll('[data-k]')];
let undoStack = [];
let redoStack = [];
let editSnapshot = null;
let saveTimer = null;
let toastTimer = null;
let panelWasOpenBeforePreview = true;

let state = {
  docType: 'quotation',
  accent: '#f2b51d',
  headerTheme: 'dark',
  invertLogo: true,
  discountMode: 'pct', // 'pct' | 'flat'
  signatureMode: 'image', // 'image' | 'typed'
  signatureImage: DEFAULT_SIGNATURE,
  sections: { ...DEFAULT_SECTIONS }
};

/* ==================== HELPERS ==================== */
function growTextarea(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

function getCurrencyCode(currencyVal) {
  const map = {
    'LKR ': 'LKR',
    '$': 'USD',
    '€': 'EUR',
    '£': 'GBP',
    'A$ ': 'AUD',
    '₹': 'INR'
  };
  return map[currencyVal] || currencyVal.trim() || 'LKR';
}

function getContrastInk(hex) {
  const clean = (hex || '#f2b51d').replace('#', '');
  if (clean.length !== 6) return '#1a1e26';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.58 ? '#1a1e26' : '#ffffff';
}

function showToast(message, actionLabel = null, onAction = null) {
  clearTimeout(toastTimer);
  $('toastMsg').textContent = message;
  const btn = $('toastAction');
  if (actionLabel && onAction) {
    btn.textContent = actionLabel;
    btn.hidden = false;
    btn.onclick = () => {
      onAction();
      $('toast').hidden = true;
    };
  } else {
    btn.hidden = true;
    btn.onclick = null;
  }
  $('toast').hidden = false;
  toastTimer = setTimeout(() => {
    $('toast').hidden = true;
  }, 4500);
}

function formatAmount(amount, currency) {
  return currency + Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function formatToday() {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: '2-digit'
  }).format(new Date());
}

/* ==================== THEME & SECTIONS ==================== */
function applyTheme() {
  const root = document.documentElement;
  root.style.setProperty('--accent', state.accent);
  root.style.setProperty('--accent-ink', getContrastInk(state.accent));

  const page = $('documentPage');
  page.dataset.headerTheme = state.headerTheme;
  page.classList.toggle('invert-logo', state.invertLogo);

  document.querySelectorAll('#accentSwatches .swatch').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.color.toLowerCase() === state.accent.toLowerCase());
  });
  $('customAccentColor').value = state.accent;

  document.querySelectorAll('#headerStyleBtns .style-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.headerStyle === state.headerTheme);
  });
  $('invertLogoToggle').checked = state.invertLogo;
}

function applySections() {
  const s = state.sections;
  $('logoWrap').hidden = !s.logo;
  $('validUntilLabel').hidden = !s.validUntil;
  $('validUntil').hidden = !s.validUntil;
  $('projectSection').hidden = !s.project;
  $('paymentSection').hidden = !s.payment;
  $('termsSection').hidden = !s.terms;
  $('signatureSection').hidden = !s.signature;
  $('footerSection').hidden = !s.footer;

  document.querySelectorAll('[data-section]').forEach(cb => {
    cb.checked = s[cb.dataset.section] !== false;
  });
}

function applyDocTypeUI() {
  const isQuote = state.docType === 'quotation';
  document.querySelectorAll('[data-doc-type]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.docType === state.docType);
  });
  $('docNoLabel').textContent = isQuote ? 'QUOTATION NO.' : 'INVOICE NO.';
  $('validUntilLabel').textContent = isQuote ? 'VALID UNTIL' : 'DUE DATE';
  $('totalLabel').textContent = isQuote ? 'ESTIMATED TOTAL' : 'TOTAL DUE';
}

function applySignatureUI() {
  document.querySelectorAll('[data-sig-mode]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.sigMode === state.signatureMode);
  });
  $('typedSigWrap').hidden = state.signatureMode !== 'typed';

  const preview = $('signaturePreview');
  if (state.signatureMode === 'typed') {
    preview.textContent = $('typedSigInput').value || 'Pramuditha Nadun';
  } else {
    const img = document.createElement('img');
    img.src = state.signatureImage || DEFAULT_SIGNATURE;
    img.alt = 'Authorised signature';
    preview.replaceChildren(img);
  }
}

function syncDynamicLabels() {
  const code = getCurrencyCode($('currency').value);
  $('amountColHeader').textContent = `Amount (${code})`;
  $('defaultRateCurrency').textContent = code;
  $('qtyColHeader').textContent = $('qtyLabel').value || 'Hrs / Qty';
  $('discountModeBtn').textContent = state.discountMode === 'pct' ? '%' : code;
}

/* ==================== SNAPSHOT / UNDO / REDO ==================== */
function getSnapshot() {
  return {
    fields: Object.fromEntries(fields.map(el => [el.dataset.k, el.value])),
    brandName: $('brandName').textContent,
    rows: [...$('invoiceRows').children].map(tr => [
      tr.querySelector('.item-title').value,
      tr.querySelector('.item-description-text').value,
      tr.querySelector('.price').value,
      tr.querySelector('.qty').value
    ]),
    logo: $('customLogo').src,
    discountVisible: !$('discountRow').hidden,
    taxVisible: !$('taxRow').hidden,
    discountValue: $('discountValue').value,
    taxPct: $('taxPct').value,
    payments: [...$('paymentRows').children].map(row => ({
      label: row.querySelector('.payment-label').value,
      amount: row.querySelector('.payment-amount-input').value
    })),
    state: {
      ...state,
      sections: { ...state.sections }
    }
  };
}

function restoreSnapshot(snapshot, shouldSave = true) {
  if (!snapshot) return;

  if (snapshot.state) {
    state = {
      ...state,
      ...snapshot.state,
      sections: { ...DEFAULT_SECTIONS, ...(snapshot.state.sections || {}) }
    };
  }

  fields.forEach(el => {
    if (snapshot.fields && snapshot.fields[el.dataset.k] !== undefined) {
      el.value = snapshot.fields[el.dataset.k];
    }
  });

  if (snapshot.brandName) {
    $('brandName').textContent = snapshot.brandName;
  } else if (snapshot.fields && snapshot.fields.bizName) {
    $('brandName').textContent = snapshot.fields.bizName;
  }

  $('invoiceRows').innerHTML = '';
  const rows = snapshot.rows && snapshot.rows.length ? snapshot.rows : [];
  rows.forEach(row => addItem(...row));

  if (typeof snapshot.logo === 'string' && /^(?:data:image\/(?:png|jpe?g|gif|webp|avif);base64,[A-Za-z0-9+/=]+|https?:\/\/\S+)$/i.test(snapshot.logo)) {
    $('customLogo').src = snapshot.logo;
    $('customLogo').hidden = false;
    $('logoFallback').hidden = true;
  }

  // Backward compatibility with v1 snapshots
  if (!snapshot.state && snapshot.signature && snapshot.signature.includes('<img')) {
    const match = snapshot.signature.match(/src="([^"]+)"/);
    if (match) state.signatureImage = match[1];
  }

  $('discountRow').hidden = snapshot.discountVisible !== true;
  $('taxRow').hidden = snapshot.taxVisible !== true;
  if (snapshot.discountValue !== undefined) {
    $('discountValue').value = snapshot.discountValue;
  } else if (snapshot.discountPct !== undefined) {
    $('discountValue').value = snapshot.discountPct;
  }
  if (snapshot.taxPct !== undefined) $('taxPct').value = snapshot.taxPct;

  $('paymentRows').innerHTML = '';
  if (Array.isArray(snapshot.payments)) {
    snapshot.payments.forEach(p => addPayment(p.label, p.amount));
  }

  applyTheme();
  applySections();
  applyDocTypeUI();
  applySignatureUI();
  syncDynamicLabels();
  syncAdjustmentButtons();
  syncOptionalFields();
  document.querySelectorAll('textarea').forEach(growTextarea);
  updateTotals(shouldSave);
}

function updateHistoryButtons() {
  $('undoAction').disabled = undoStack.length === 0;
  $('redoAction').disabled = redoStack.length === 0;
}

function pushUndo() {
  undoStack.push(getSnapshot());
  if (undoStack.length > 50) undoStack.shift();
  redoStack = [];
  updateHistoryButtons();
}

/* ==================== LINE ITEMS ==================== */
function addItem(title = 'New item', description = 'Item description', price = null, qty = 1) {
  const defaultUnitPrice = parseFloat($('defaultUnitPrice').value) || 0;
  if (price === null) price = defaultUnitPrice;

  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td>
      <div class="item-description">
        <input class="item-title b" value="" placeholder="Item title">
        <input class="item-description-text" value="" placeholder="Optional details">
      </div>
    </td>
    <td><input class="n price" type="number" min="0" step="0.01" value="0" aria-label="Unit price"></td>
    <td><input class="n qty" type="number" min="0" step="any" value="1" aria-label="Quantity"></td>
    <td class="rowAmount"></td>
    <td class="row-actions-cell editor-only">
      <div class="row-actions">
        <button type="button" class="row-act-btn move-up" title="Move up" aria-label="Move up">↑</button>
        <button type="button" class="row-act-btn move-down" title="Move down" aria-label="Move down">↓</button>
        <button type="button" class="row-act-btn dup" title="Duplicate row" aria-label="Duplicate row">⧉</button>
        <button type="button" class="row-act-btn del" title="Remove row" aria-label="Remove row">×</button>
      </div>
    </td>
  `;

  tr.querySelector('.item-title').value = title;
  tr.querySelector('.item-description-text').value = description;
  tr.querySelector('.price').value = price;
  tr.querySelector('.qty').value = qty;

  tr.querySelector('.qty').addEventListener('input', () => {
    const descInput = tr.querySelector('.item-description-text');
    const hrs = Math.max(0, parseFloat(tr.querySelector('.qty').value) || 0);
    descInput.value = descInput.value
      .replace(/\((\d+(?:\.\d+)?)\s+days?\)/i, () => {
        const days = Math.round((hrs / 8) * 10) / 10;
        return `(${days} ${days === 1 ? 'day' : 'days'})`;
      })
      .replace(/\((\d+(?:\.\d+)?)\s+(hrs?|hours?)\)/i, (_, _n, unit) => {
        const isShort = unit.toLowerCase().startsWith('hr');
        const label = isShort ? (hrs === 1 ? 'hr' : 'hrs') : (hrs === 1 ? 'hour' : 'hours');
        return `(${hrs} ${label})`;
      });
  });

  tr.querySelector('.move-up').onclick = () => {
    if (!tr.previousElementSibling) return;
    pushUndo();
    tr.parentNode.insertBefore(tr, tr.previousElementSibling);
    save();
  };

  tr.querySelector('.move-down').onclick = () => {
    if (!tr.nextElementSibling) return;
    pushUndo();
    tr.parentNode.insertBefore(tr.nextElementSibling, tr);
    save();
  };

  tr.querySelector('.dup').onclick = () => {
    pushUndo();
    const newRow = addItem(
      tr.querySelector('.item-title').value,
      tr.querySelector('.item-description-text').value,
      tr.querySelector('.price').value,
      tr.querySelector('.qty').value
    );
    tr.parentNode.insertBefore(newRow, tr.nextElementSibling);
    updateTotals();
  };

  tr.querySelector('.del').onclick = () => {
    pushUndo();
    tr.remove();
    updateTotals();
  };

  $('invoiceRows').appendChild(tr);
  return tr;
}

function restoreDefaultItems() {
  $('invoiceRows').innerHTML = '';
  const unitPrice = parseFloat($('defaultUnitPrice').value) || 1800;
  defaultItems.forEach(item => addItem(item[0], item[1], item[2] === 1800 ? unitPrice : item[2], item[3]));
  updateTotals();
}

function addPayment(label = null, amount = 0) {
  const count = $('paymentRows').children.length + 1;
  const row = document.createElement('div');
  row.className = 'line payment-row-line';
  row.innerHTML = `
    <input type="text" class="adj-name-input payment-label" value="" placeholder="Phase payment" aria-label="Payment label">
    <input type="number" min="0" step="any" class="payment-amount-input" value="0" aria-label="Payment amount">
    <b class="payment-formatted"></b>
    <button type="button" class="remove-adjustment editor-only" title="Remove payment">×</button>
  `;

  row.querySelector('.payment-label').value = label || `Phase ${count} payment`;
  row.querySelector('.payment-amount-input').value = amount ?? 0;

  row.querySelector('.remove-adjustment').onclick = () => {
    pushUndo();
    row.remove();
    updateTotals();
  };

  $('paymentRows').appendChild(row);
  return row;
}

/* ==================== TOTALS & SYNC ==================== */
function updateTotals(shouldSave = true) {
  const currency = $('currency').value;
  let subtotal = 0;

  [...$('invoiceRows').children].forEach(tr => {
    const price = parseFloat(tr.querySelector('.price').value) || 0;
    const qty = parseFloat(tr.querySelector('.qty').value) || 0;
    const amount = price * qty;
    subtotal += amount;
    tr.querySelector('.rowAmount').textContent = formatAmount(amount, currency);
  });

  const discountRaw = Math.max(0, parseFloat($('discountValue').value) || 0);
  const discountAmount = $('discountRow').hidden
    ? 0
    : state.discountMode === 'pct'
      ? subtotal * Math.min(100, discountRaw) / 100
      : Math.min(subtotal, discountRaw);

  const taxPct = $('taxRow').hidden ? 0 : Math.max(0, parseFloat($('taxPct').value) || 0);
  const taxAmount = (subtotal - discountAmount) * taxPct / 100;
  const total = Math.max(0, subtotal - discountAmount + taxAmount);

  let totalPaid = 0;
  [...$('paymentRows').children].forEach(row => {
    const paid = Math.max(0, parseFloat(row.querySelector('.payment-amount-input').value) || 0);
    totalPaid += paid;
    row.querySelector('.payment-formatted').textContent = paid > 0
      ? `- ${formatAmount(paid, currency)}`
      : formatAmount(0, currency);
  });

  const balanceDue = Math.max(0, total - totalPaid);

  $('subtotal').textContent = formatAmount(subtotal, currency);
  $('discountAmount').textContent = discountAmount > 0 ? `- ${formatAmount(discountAmount, currency)}` : formatAmount(0, currency);
  $('taxAmount').textContent = formatAmount(taxAmount, currency);
  $('totalDue').textContent = formatAmount(balanceDue, currency);

  if (state.docType === 'quotation') {
    $('totalLabel').textContent = 'ESTIMATED TOTAL';
  } else {
    $('totalLabel').textContent = totalPaid > 0 ? 'BALANCE DUE' : 'TOTAL DUE';
  }

  const title = $('documentTitle').value || 'Quotation';
  const client = document.querySelector('[data-k="clientName"]').value || 'Draft';
  document.title = `${title} - ${client}`;

  if (shouldSave) save();
}

function save() {
  clearTimeout(saveTimer);
  const badge = $('saveStatus');
  badge.textContent = 'Saving...';
  badge.classList.add('saving');
  saveTimer = setTimeout(() => {
    badge.textContent = 'Saved';
    badge.classList.remove('saving');
  }, 260);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(getSnapshot()));
  } catch (error) {
    badge.textContent = 'Not saved';
  }
}

function syncOptionalFields() {
  // Mark empty optional fields with .is-empty (visible in Edit Mode, hidden in Preview & Print)
  document.querySelectorAll('.opt-field').forEach(input => {
    const empty = input.value.trim().length === 0;
    input.classList.toggle('is-empty', empty);
    if (input.id === 'validUntil') {
      $('validUntilLabel').classList.toggle('is-empty', empty);
    }
  });

  document.querySelectorAll('.opt-row').forEach(row => {
    const input = row.querySelector('input');
    row.classList.toggle('is-empty', !input || input.value.trim().length === 0);
  });

  // Hide entire payment section in Preview/Print if all 3 bank fields are empty
  const allBankEmpty = ['bank', 'accountName', 'accountNumber'].every(
    key => !document.querySelector(`.payment-editor [data-k="${key}"]`).value.trim()
  );
  $('paymentSection').classList.toggle('is-empty', allBankEmpty);
}

function syncAdjustmentButtons() {
  $('addDiscount').hidden = !$('discountRow').hidden;
  $('addTax').hidden = !$('taxRow').hidden;
}

function getInvoiceCount() {
  return Math.max(1, parseInt(localStorage.getItem(COUNT_KEY) || '1', 10));
}

function formatDocNumber(count, docType = state.docType) {
  const prefix = docType === 'quotation' ? 'QUO' : 'INV';
  return `${prefix} / ${String(count).padStart(4, '0')}`;
}

function setDocumentNumbers(count) {
  $('invoiceNo').value = formatDocNumber(count, state.docType);
  $('docDate').value = formatToday();
}

/* ==================== HISTORY ==================== */
function getInvoiceHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY));
    return Array.isArray(raw) ? raw : [];
  } catch (error) {
    return [];
  }
}

function saveToHistory(snapshot = getSnapshot()) {
  const fieldsMap = snapshot.fields || {};
  const invoiceNo = fieldsMap.invoiceNo || formatDocNumber(getInvoiceCount());
  const entry = {
    id: `${invoiceNo}-${Date.now()}`,
    dedupeKey: `${invoiceNo}|${fieldsMap.clientName || ''}|${fieldsMap.projectName || ''}`,
    invoiceNo,
    docTitle: fieldsMap.documentTitle || 'QUOTATION',
    docDate: fieldsMap.docDate || formatToday(),
    clientName: fieldsMap.clientName || 'No client',
    projectName: fieldsMap.projectName || 'Untitled project',
    totalText: $('totalDue') ? $('totalDue').textContent : '',
    savedAt: new Date().toISOString(),
    snapshot
  };

  const history = getInvoiceHistory().filter(item => item.dedupeKey !== entry.dedupeKey && item.invoiceNo !== entry.invoiceNo);
  history.unshift(entry);
  if (history.length > 50) history.length = 50;
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch (error) {}
  renderHistory();
}

function renderHistory() {
  const list = $('historyList');
  const history = getInvoiceHistory();
  if (!history.length) {
    list.innerHTML = '<div class="history-empty">No saved documents yet.<br>Click <strong>Save Copy</strong>, <strong>Print / PDF</strong>, or <strong>+ New</strong> to save a snapshot here.</div>';
    return;
  }

  list.replaceChildren();
  history.forEach(item => {
    const card = document.createElement('div');
    card.className = 'history-item';

    const top = document.createElement('div');
    top.className = 'history-top';

    const title = document.createElement('div');
    title.className = 'history-title';
    title.textContent = `${item.invoiceNo} · ${item.clientName}`;

    const total = document.createElement('div');
    total.className = 'history-total';
    total.textContent = item.totalText || '';

    top.append(title, total);

    const meta = document.createElement('div');
    meta.className = 'history-meta';
    meta.textContent = [item.projectName, item.docDate].filter(Boolean).join(' · ');

    const actions = document.createElement('div');
    actions.className = 'history-actions';

    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'panel-btn';
    loadBtn.textContent = 'Load';
    loadBtn.onclick = () => {
      pushUndo();
      restoreSnapshot(item.snapshot);
      showToast(`Loaded ${item.invoiceNo}`);
    };

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'panel-btn subtle';
    dupBtn.textContent = 'Duplicate';
    dupBtn.onclick = () => {
      pushUndo();
      const nextCount = getInvoiceCount() + 1;
      localStorage.setItem(COUNT_KEY, String(nextCount));
      restoreSnapshot(item.snapshot, false);
      setDocumentNumbers(nextCount);
      updateTotals();
      showToast(`Duplicated as ${$('invoiceNo').value}`);
    };

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'panel-btn subtle';
    delBtn.textContent = 'Delete';
    delBtn.onclick = () => {
      const updated = getInvoiceHistory().filter(h => h.id !== item.id);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
      } catch (error) {}
      renderHistory();
    };

    actions.append(loadBtn, dupBtn, delBtn);
    card.append(top, meta, actions);
    list.appendChild(card);
  });
}

/* ==================== PANEL & MODE CONTROLS ==================== */
function setPanelOpen(open) {
  document.body.classList.toggle('panel-open', open);
  $('togglePanel').classList.toggle('active', open);
  $('togglePanel').setAttribute('aria-expanded', String(open));
}

function setMode(isEdit) {
  document.body.classList.toggle('edit-mode', isEdit);
  $('modeEdit').classList.toggle('active', isEdit);
  $('modeEdit').setAttribute('aria-pressed', String(isEdit));
  $('modePreview').classList.toggle('active', !isEdit);
  $('modePreview').setAttribute('aria-pressed', String(!isEdit));

  if (!isEdit) {
    panelWasOpenBeforePreview = document.body.classList.contains('panel-open');
    setPanelOpen(false);
  } else if (panelWasOpenBeforePreview && window.innerWidth > 1220) {
    setPanelOpen(true);
  }

  if ($('mobileModeToggle')) {
    $('mobileModeToggle').textContent = isEdit ? 'Preview' : 'Edit Doc';
    $('mobileModeToggle').classList.toggle('active', !isEdit);
  }
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-pane').forEach(pane => {
    pane.hidden = pane.id !== `tab-${tabName}`;
    pane.classList.toggle('active', !pane.hidden);
  });
  if (tabName === 'history') renderHistory();
}

/* ==================== INITIAL LOAD ==================== */
function load() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch (error) {}

  if (saved) {
    restoreSnapshot(saved, false);
    if (!$('docDate').value) $('docDate').value = formatToday();
    if (!$('invoiceNo').value) $('invoiceNo').value = formatDocNumber(getInvoiceCount());
  } else {
    restoreDefaultItems();
    setDocumentNumbers(getInvoiceCount());
    applyTheme();
    applySections();
    applyDocTypeUI();
    applySignatureUI();
    syncDynamicLabels();
    syncAdjustmentButtons();
    syncOptionalFields();
    document.querySelectorAll('textarea').forEach(growTextarea);
    updateTotals(false);
  }

  // Collapse panel by default on narrower screens so canvas is immediately visible
  if (window.innerWidth <= 1220) {
    setPanelOpen(false);
  }
  renderHistory();
}

load();

/* ==================== EVENT LISTENERS ==================== */
document.addEventListener('focusin', event => {
  if (event.target.matches('input, textarea, [contenteditable]')) {
    editSnapshot = getSnapshot();
  }
});

document.addEventListener('input', event => {
  const target = event.target;

  // Two-way sync between header #brandName and settings bizName
  if (target.id === 'brandName') {
    $('bizNameInput').value = target.innerText.replace(/\n+/g, ' ').trim();
  } else if (target.id === 'bizNameInput') {
    $('brandName').textContent = target.value;
  }

  if (target.dataset.k) {
    document.querySelectorAll(`[data-k="${target.dataset.k}"]`).forEach(el => {
      if (el !== target) el.value = target.value;
    });
  }

  if (target.id === 'typedSigInput' && state.signatureMode === 'typed') {
    applySignatureUI();
  }

  if (target.tagName === 'TEXTAREA') growTextarea(target);
  syncDynamicLabels();
  syncOptionalFields();
  updateTotals();
});

document.addEventListener('change', event => {
  if (event.target.matches('input, textarea, select') && editSnapshot) {
    undoStack.push(editSnapshot);
    redoStack = [];
    editSnapshot = null;
    updateHistoryButtons();
  }
  syncDynamicLabels();
  syncOptionalFields();
  updateTotals();
});

// Keyboard shortcuts
document.addEventListener('keydown', event => {
  const isMod = event.ctrlKey || event.metaKey;
  const inField = event.target.matches('input, textarea, [contenteditable]');

  if (event.key === 'Escape' && document.body.classList.contains('panel-open') && window.innerWidth <= 1220) {
    setPanelOpen(false);
  }

  if (isMod && !inField && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) {
      $('redoAction').click();
    } else {
      $('undoAction').click();
    }
  } else if (isMod && !inField && event.key.toLowerCase() === 'y') {
    event.preventDefault();
    $('redoAction').click();
  }
});

// Document type switcher (Quotation / Invoice)
document.querySelectorAll('[data-doc-type]').forEach(btn => {
  btn.onclick = () => {
    const nextType = btn.dataset.docType;
    if (nextType === state.docType) return;
    pushUndo();
    state.docType = nextType;
    const currentTitle = $('documentTitle').value.trim().toUpperCase();
    if (!currentTitle || currentTitle === 'QUOTATION' || currentTitle === 'INVOICE') {
      $('documentTitle').value = nextType === 'quotation' ? 'QUOTATION' : 'INVOICE';
    }
    const currentNo = $('invoiceNo').value.trim();
    if (/^(QUO|INV)\s*\/\s*\d+$/i.test(currentNo)) {
      const numPart = currentNo.split('/')[1].trim();
      $('invoiceNo').value = `${nextType === 'quotation' ? 'QUO' : 'INV'} / ${numPart}`;
    }
    applyDocTypeUI();
    updateTotals();
  };
});

// Edit / Preview mode
$('modeEdit').onclick = () => setMode(true);
$('modePreview').onclick = () => setMode(false);

if ($('mobileModeToggle')) {
  $('mobileModeToggle').onclick = () => {
    setMode(!document.body.classList.contains('edit-mode'));
  };
}

if ($('mobileAddItem')) {
  $('mobileAddItem').onclick = () => {
    if (!document.body.classList.contains('edit-mode')) setMode(true);
    pushUndo();
    const tr = addItem();
    updateTotals();
    tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      const titleInput = tr.querySelector('.item-title');
      if (titleInput) {
        titleInput.focus();
        titleInput.select();
      }
    }, 180);
  };
}

if ($('mobileOpenPanel')) {
  $('mobileOpenPanel').onclick = () => $('togglePanel').click();
}

// Panel toggle & tabs
$('togglePanel').onclick = () => {
  const open = !document.body.classList.contains('panel-open');
  if (open && !document.body.classList.contains('edit-mode')) {
    setMode(true);
  }
  setPanelOpen(open);
};
$('closePanel').onclick = () => setPanelOpen(false);
$('panelBackdrop').onclick = () => setPanelOpen(false);

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

// Theme controls
document.querySelectorAll('#accentSwatches .swatch').forEach(btn => {
  btn.onclick = () => {
    pushUndo();
    state.accent = btn.dataset.color;
    applyTheme();
    save();
  };
});

$('customAccentColor').addEventListener('input', event => {
  state.accent = event.target.value;
  applyTheme();
  save();
});

document.querySelectorAll('#headerStyleBtns .style-pill').forEach(btn => {
  btn.onclick = () => {
    pushUndo();
    state.headerTheme = btn.dataset.headerStyle;
    applyTheme();
    save();
  };
});

$('invertLogoToggle').onchange = event => {
  pushUndo();
  state.invertLogo = event.target.checked;
  applyTheme();
  save();
};

// Section visibility toggles
document.querySelectorAll('[data-section]').forEach(cb => {
  cb.onchange = () => {
    pushUndo();
    state.sections[cb.dataset.section] = cb.checked;
    applySections();
    save();
  };
});

// Undo / Redo
$('undoAction').onclick = () => {
  if (!undoStack.length) return;
  redoStack.push(getSnapshot());
  restoreSnapshot(undoStack.pop());
  updateHistoryButtons();
};

$('redoAction').onclick = () => {
  if (!redoStack.length) return;
  undoStack.push(getSnapshot());
  restoreSnapshot(redoStack.pop());
  updateHistoryButtons();
};

// Line item actions
$('addItem').onclick = () => {
  pushUndo();
  const tr = addItem();
  updateTotals();
  tr.querySelector('.item-title').focus();
  tr.querySelector('.item-title').select();
};

$('clearItems').onclick = () => {
  pushUndo();
  $('invoiceRows').innerHTML = '';
  updateTotals();
  showToast('Cleared all line items', 'Undo', () => $('undoAction').click());
};

$('restoreItems').onclick = () => {
  pushUndo();
  restoreDefaultItems();
  showToast('Restored default line items');
};

function applyDefaultRateToAll() {
  pushUndo();
  const unitPrice = parseFloat($('defaultUnitPrice').value) || 0;
  [...$('invoiceRows').children].forEach(tr => {
    tr.querySelector('.price').value = unitPrice;
  });
  updateTotals();
  showToast(`Applied ${formatAmount(unitPrice, $('currency').value)} to all items`);
}

$('applyUnitPrice').onclick = applyDefaultRateToAll;
$('applyUnitPricePanel').onclick = applyDefaultRateToAll;

$('clearClient').onclick = () => {
  pushUndo();
  ['clientName', 'clientPhone', 'clientEmail', 'clientAddress'].forEach(key => {
    document.querySelector(`[data-k="${key}"]`).value = '';
  });
  syncOptionalFields();
  updateTotals();
};

// Discount & Tax
$('addDiscount').onclick = () => {
  pushUndo();
  $('discountRow').hidden = false;
  $('discountValue').value = '0';
  syncAdjustmentButtons();
  updateTotals();
  $('discountValue').focus();
};

$('discountModeBtn').onclick = () => {
  pushUndo();
  state.discountMode = state.discountMode === 'pct' ? 'flat' : 'pct';
  syncDynamicLabels();
  updateTotals();
};

$('removeDiscount').onclick = () => {
  pushUndo();
  $('discountRow').hidden = true;
  $('discountValue').value = '0';
  syncAdjustmentButtons();
  updateTotals();
};

$('addTax').onclick = () => {
  pushUndo();
  $('taxRow').hidden = false;
  $('taxPct').value = '0';
  syncAdjustmentButtons();
  updateTotals();
  $('taxPct').focus();
};

$('removeTax').onclick = () => {
  pushUndo();
  $('taxRow').hidden = true;
  $('taxPct').value = '0';
  syncAdjustmentButtons();
  updateTotals();
};

$('addPayment').onclick = () => {
  pushUndo();
  const row = addPayment();
  updateTotals();
  const amtInput = row.querySelector('.payment-amount-input');
  amtInput.focus();
  amtInput.select();
};

// New document & Undo via toast
$('newInvoice').onclick = () => {
  saveToHistory();
  sessionStorage.setItem(UNDO_INVOICE_KEY, JSON.stringify(getSnapshot()));
  const nextCount = getInvoiceCount() + 1;
  localStorage.setItem(COUNT_KEY, String(nextCount));
  ['clientName', 'clientPhone', 'clientEmail', 'clientAddress', 'projectName', 'validUntil'].forEach(key => {
    const el = document.querySelector(`[data-k="${key}"]`);
    if (el) el.value = '';
  });
  $('paymentRows').innerHTML = '';
  restoreDefaultItems();
  setDocumentNumbers(nextCount);
  syncOptionalFields();
  updateTotals();

  showToast(`Created ${$('invoiceNo').value}`, 'Undo', () => {
    let backup = null;
    try {
      backup = JSON.parse(sessionStorage.getItem(UNDO_INVOICE_KEY));
    } catch (error) {}
    if (!backup) return;
    restoreSnapshot(backup);
    localStorage.setItem(COUNT_KEY, String(Math.max(1, getInvoiceCount() - 1)));
    sessionStorage.removeItem(UNDO_INVOICE_KEY);
  });
};

// Print / Save PDF
$('print').onclick = () => {
  saveToHistory();
  window.print();
};

$('saveSnapshotNow').onclick = () => {
  saveToHistory();
  showToast(`Saved ${$('invoiceNo').value} to History`);
};

// Logo & Signature uploads
$('logoWrap').onclick = () => {
  if (document.body.classList.contains('edit-mode')) $('logoInput').click();
};

$('logoInput').onchange = event => {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    pushUndo();
    $('customLogo').src = reader.result;
    $('customLogo').hidden = false;
    $('logoFallback').hidden = true;
    save();
    showToast('Logo updated');
  };
  reader.readAsDataURL(file);
};

$('resetLogo').onclick = () => {
  pushUndo();
  $('customLogo').src = DEFAULT_LOGO;
  $('customLogo').hidden = false;
  $('logoFallback').hidden = true;
  save();
  showToast('Logo reset to default');
};

document.querySelectorAll('[data-sig-mode]').forEach(btn => {
  btn.onclick = () => {
    pushUndo();
    state.signatureMode = btn.dataset.sigMode;
    applySignatureUI();
    save();
  };
});

$('signatureInput').onchange = event => {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    pushUndo();
    state.signatureMode = 'image';
    state.signatureImage = reader.result;
    applySignatureUI();
    save();
    showToast('Signature updated');
  };
  reader.readAsDataURL(file);
};

$('resetSignature').onclick = () => {
  pushUndo();
  state.signatureMode = 'image';
  state.signatureImage = DEFAULT_SIGNATURE;
  applySignatureUI();
  save();
  showToast('Signature reset to default');
};

// Export / Import JSON
$('exportJson').onclick = () => {
  const data = JSON.stringify(getSnapshot(), null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeNo = ($('invoiceNo').value || 'quotation').replace(/[^a-z0-9-_]+/gi, '_');
  a.href = url;
  a.download = `${safeNo}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Exported JSON template');
};

$('importJson').onchange = event => {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      pushUndo();
      restoreSnapshot(parsed);
      showToast('Imported JSON template');
    } catch (err) {
      showToast('Invalid JSON file');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
};

// Reset current document
let resetArmed = false;
$('reset').onclick = event => {
  if (!resetArmed) {
    resetArmed = true;
    event.target.textContent = 'Click again to confirm reset';
    setTimeout(() => {
      resetArmed = false;
      event.target.textContent = 'Reset Current Document';
    }, 3000);
    return;
  }
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(COUNT_KEY);
  location.reload();
};

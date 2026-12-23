const $ = id => document.getElementById(id);

const STORAGE_KEY = 'art-gallery-invoice-v1';
const COUNT_KEY = 'art-gallery-invoice-count';
const UNDO_INVOICE_KEY = 'art-gallery-invoice-new-backup';
const HISTORY_KEY = 'art-gallery-invoice-history-v1';
const fields = [...document.querySelectorAll('[data-k]')];

const defaultItems = [
  ['Requirement gathering', 'Scope and feature discussion', 1800, 2],
  ['Website design', 'UI/UX design (1 day)', 1800, 8],
  ['Website development', 'Development, database connection and payment setup (3 days)', 1800, 24],
  ['QR payment security', 'Tamper detection, automatic hiding and email alert (1 day)', 1800, 8],
  ['Website testing', 'Testing and fixes (1 day)', 1800, 8],
  ['Hosting and database', 'Free tier', 0, 1],
  ['Domain', 'Domain registration', 8000, 1]
];

let undoStack = [];
let redoStack = [];
let editSnapshot = null;
let saveTimer = null;

function growTextarea(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

function getSnapshot() {
  return {
    fields: Object.fromEntries(fields.map(el => [el.dataset.k, el.value])),
    brandName: $('brandName').innerHTML,
    rows: [...$('invoiceRows').children].map(tr => [
      tr.querySelector('.item-title').value,
      tr.querySelector('.item-description-text').value,
      tr.querySelector('.price').value,
      tr.querySelector('.qty').value
    ]),
    logo: $('customLogo').src,
    signature: $('signaturePreview').innerHTML,
    discountVisible: !$('discountRow').hidden,
    taxVisible: !$('taxRow').hidden,
    discountPct: $('discountPct').value,
    taxPct: $('taxPct').value
  };
}

function restoreSnapshot(snapshot) {
  fields.forEach(el => {
    if (snapshot.fields && snapshot.fields[el.dataset.k] !== undefined) {
      el.value = snapshot.fields[el.dataset.k];
    }
  });
  $('invoiceRows').innerHTML = '';
  (snapshot.rows || []).forEach(row => addItem(...row));
  if (snapshot.logo) {
    $('customLogo').src = snapshot.logo;
    $('customLogo').hidden = false;
  }
  if (snapshot.signature && snapshot.signature.includes('<img')) {
    $('signaturePreview').innerHTML = snapshot.signature;
  } else {
    $('signaturePreview').innerHTML = '<img src="assets/signature.png" alt="Pramuditha Nadun signature">';
  }
  if (snapshot.brandName) $('brandName').innerHTML = snapshot.brandName;
  $('discountRow').hidden = snapshot.discountVisible !== true;
  $('taxRow').hidden = snapshot.taxVisible !== true;
  if (snapshot.discountPct !== undefined) $('discountPct').value = snapshot.discountPct;
  if (snapshot.taxPct !== undefined) $('taxPct').value = snapshot.taxPct;
  syncAdjustmentButtons();
  syncOptionalFields();
  updateTotals();
  save();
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

function formatAmount(amount, currency) {
  return currency + Number(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function addItem(title = 'New item', description = 'Item description', price = null, qty = 1) {
  const defaultUnitPrice = parseFloat(document.querySelector('[data-k="defaultUnitPrice"]').value) || 1800;
  if (price === null) price = defaultUnitPrice;
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td>
      <div class="item-description">
        <input class="item-title b" value="">
        <input class="item-description-text s" value="">
      </div>
      <button type="button" class="row-remove" title="Remove item">x</button>
    </td>
    <td><input class="n price" type="number" min="0" step="0.01" value="0"></td>
    <td><input class="n qty" type="number" min="0" step="1" value="1"></td>
    <td class="rowAmount"></td>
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
  tr.querySelector('.row-remove').onclick = () => {
    pushUndo();
    tr.remove();
    updateTotals();
  };
  $('invoiceRows').appendChild(tr);
}

function restoreDefaultItems() {
  $('invoiceRows').innerHTML = '';
  const unitPrice = parseFloat(document.querySelector('[data-k="defaultUnitPrice"]').value) || 1800;
  defaultItems.forEach(item => addItem(item[0], item[1], item[2] === 1800 ? unitPrice : item[2], item[3]));
  updateTotals();
}

function updateTotals() {
  const currency = $('currency').value;
  let subtotal = 0;

  [...$('invoiceRows').children].forEach(tr => {
    const price = parseFloat(tr.querySelector('.price').value) || 0;
    const qty = parseFloat(tr.querySelector('.qty').value) || 0;
    const amount = price * qty;
    subtotal += amount;
    tr.querySelector('.rowAmount').textContent = formatAmount(amount, currency);
  });

  const discountPct = Math.max(0, parseFloat($('discountPct').value) || 0);
  const taxPct = Math.max(0, parseFloat($('taxPct').value) || 0);
  const discountAmount = subtotal * discountPct / 100;
  const taxAmount = (subtotal - discountAmount) * taxPct / 100;
  const total = subtotal - discountAmount + taxAmount;

  $('subtotal').textContent = formatAmount(subtotal, currency);
  $('discountAmount').textContent = formatAmount(discountAmount, currency);
  $('taxAmount').textContent = formatAmount(taxAmount, currency);
  $('totalDue').textContent = formatAmount(total, currency);

  document.title = `${$('documentTitle').value} - ${document.querySelector('[data-k="clientName"]').value || 'Invoice'}`;
  save();
}

function save() {
  clearTimeout(saveTimer);
  $('saveStatus').textContent = 'Saving...';
  saveTimer = setTimeout(() => $('saveStatus').textContent = 'Saved', 300);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(getSnapshot()));
  } catch (error) {
    $('saveStatus').textContent = 'Not saved';
  }
}

function syncOptionalFields() {
  ['clientPhone', 'clientEmail', 'clientAddress'].forEach(key => {
    const input = document.querySelector(`[data-k="${key}"]`);
    input.hidden = input.value.trim().length === 0;
  });
}

function syncAdjustmentButtons() {
  $('addDiscount').hidden = !$('discountRow').hidden;
  $('addTax').hidden = !$('taxRow').hidden;
}

function getInvoiceCount() {
  return Math.max(1, parseInt(localStorage.getItem(COUNT_KEY) || '1', 10));
}

function setInvoiceNumbers(count) {
  document.querySelector('[data-k="invoiceNo"]').value = `INV / ${String(count).padStart(4, '0')}`;
  document.querySelector('[data-k="docDate"]').value = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: '2-digit'
  }).format(new Date());
}

function load() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch (error) {}

  if (saved) {
    fields.forEach(el => {
      if (saved.fields && saved.fields[el.dataset.k] !== undefined) {
        el.value = saved.fields[el.dataset.k];
      }
    });
    if (saved.rows && saved.rows.length) {
      saved.rows.forEach(row => addItem(...row));
    } else {
      restoreDefaultItems();
    }
    if (saved.logo) {
      $('customLogo').src = saved.logo;
    }
    if (saved.signature && saved.signature.includes('<img')) {
      $('signaturePreview').innerHTML = saved.signature;
    } else {
      $('signaturePreview').innerHTML = '<img src="assets/signature.png" alt="Pramuditha Nadun signature">';
    }
    if (saved.discountPct !== undefined) $('discountPct').value = saved.discountPct;
    if (saved.taxPct !== undefined) $('taxPct').value = saved.taxPct;
    $('discountRow').hidden = !(saved.discountVisible === true && parseFloat(saved.discountPct || '0') > 0);
    $('taxRow').hidden = !(saved.taxVisible === true && parseFloat(saved.taxPct || '0') > 0);
  } else {
    restoreDefaultItems();
  }

  setInvoiceNumbers(getInvoiceCount());
  syncOptionalFields();
  syncAdjustmentButtons();
  document.querySelectorAll('textarea').forEach(growTextarea);
  updateTotals();
}

load();

document.addEventListener('focusin', event => {
  if (event.target.matches('input, textarea, [contenteditable]')) {
    editSnapshot = getSnapshot();
  }
});

document.addEventListener('input', event => {
  if (event.target.id === 'brandName') {
    const setting = document.querySelector('.settings-grid [data-k="bizName"]');
    if (setting) setting.value = event.target.innerText.replace(/\n/g, ' ');
  }
  if (event.target.dataset.k) {
    document.querySelectorAll(`[data-k="${event.target.dataset.k}"]`).forEach(el => {
      if (el !== event.target) el.value = event.target.value;
    });
  }
  if (event.target.tagName === 'TEXTAREA') growTextarea(event.target);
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
  updateTotals();
});

$('editMode').onclick = () => {
  document.body.classList.toggle('edit-mode');
  const active = document.body.classList.contains('edit-mode');
  $('editMode').textContent = active ? 'Editing On' : 'Preview Mode';
  $('editMode').setAttribute('aria-pressed', String(active));
};

$('toggleSettings').onclick = () => {
  $('settingsPanel').hidden = !$('settingsPanel').hidden;
};
$('closeSettings').onclick = () => $('settingsPanel').hidden = true;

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

$('addItem').onclick = () => {
  pushUndo();
  addItem();
  updateTotals();
};

$('clearItems').onclick = () => {
  pushUndo();
  $('invoiceRows').innerHTML = '';
  updateTotals();
};

$('restoreItems').onclick = () => {
  pushUndo();
  restoreDefaultItems();
};

$('applyUnitPrice').onclick = () => {
  pushUndo();
  const unitPrice = parseFloat($('defaultUnitPrice').value) || 0;
  [...$('invoiceRows').children].forEach(tr => {
    tr.querySelector('.price').value = unitPrice;
  });
  updateTotals();
};

$('clearClient').onclick = () => {
  pushUndo();
  ['clientName', 'clientPhone', 'clientEmail', 'clientAddress'].forEach(key => {
    document.querySelector(`[data-k="${key}"]`).value = '';
  });
  syncOptionalFields();
  updateTotals();
};

$('addDiscount').onclick = () => {
  pushUndo();
  $('discountRow').hidden = false;
  $('discountPct').value = '0';
  syncAdjustmentButtons();
  updateTotals();
};

$('removeDiscount').onclick = () => {
  pushUndo();
  $('discountRow').hidden = true;
  $('discountPct').value = '0';
  syncAdjustmentButtons();
  updateTotals();
};

$('addTax').onclick = () => {
  pushUndo();
  $('taxRow').hidden = false;
  $('taxPct').value = '0';
  syncAdjustmentButtons();
  updateTotals();
};

$('removeTax').onclick = () => {
  pushUndo();
  $('taxRow').hidden = true;
  $('taxPct').value = '0';
  syncAdjustmentButtons();
  updateTotals();
};

$('newInvoice').onclick = () => {
  saveToHistory();
  sessionStorage.setItem(UNDO_INVOICE_KEY, JSON.stringify(getSnapshot()));
  const nextCount = getInvoiceCount() + 1;
  localStorage.setItem(COUNT_KEY, String(nextCount));
  ['clientName', 'clientPhone', 'clientEmail', 'clientAddress', 'projectName'].forEach(key => {
    document.querySelector(`[data-k="${key}"]`).value = '';
  });
  restoreDefaultItems();
  setInvoiceNumbers(nextCount);
  $('undoInvoice').hidden = false;
  updateTotals();
};

$('undoInvoice').onclick = () => {
  let snapshot = null;
  try {
    snapshot = JSON.parse(sessionStorage.getItem(UNDO_INVOICE_KEY));
  } catch (error) {}
  if (!snapshot) return;
  restoreSnapshot(snapshot);
  localStorage.setItem(COUNT_KEY, String(getInvoiceCount() - 1));
  setInvoiceNumbers(getInvoiceCount());
  sessionStorage.removeItem(UNDO_INVOICE_KEY);
  $('undoInvoice').hidden = true;
};

$('print').onclick = () => {
  saveToHistory();
  window.print();
};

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
  const invoiceNo = fieldsMap.invoiceNo || 'INV / 0001';
  const entry = {
    id: invoiceNo,
    invoiceNo,
    docDate: fieldsMap.docDate || '',
    clientName: fieldsMap.clientName || 'No client',
    projectName: fieldsMap.projectName || 'Untitled project',
    totalText: $('totalAmount') ? $('totalAmount').textContent : '',
    savedAt: new Date().toISOString(),
    snapshot
  };
  const history = getInvoiceHistory().filter(item => item.id !== entry.id);
  history.unshift(entry);
  if (history.length > 50) history.length = 50;
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch (error) {}
  if (!$('historyPanel').hidden) renderHistory();
}

function renderHistory() {
  const list = $('historyList');
  const history = getInvoiceHistory();
  if (!history.length) {
    list.innerHTML = '<div class="history-empty">No saved invoices yet. Invoices are saved automatically when you print/save as PDF or create a new invoice.</div>';
    return;
  }
  list.replaceChildren();
  history.forEach(item => {
    const row = document.createElement('div');
    row.className = 'history-item';

    const info = document.createElement('div');
    info.className = 'history-info';

    const title = document.createElement('div');
    title.className = 'history-title';
    title.textContent = `${item.invoiceNo} · ${item.clientName}`;

    const meta = document.createElement('div');
    meta.className = 'history-meta';
    meta.textContent = [item.projectName, item.docDate, item.totalText].filter(Boolean).join(' · ');

    info.append(title, meta);

    const actions = document.createElement('div');
    actions.className = 'history-actions';

    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.textContent = 'View';
    viewBtn.onclick = () => {
      pushUndo();
      restoreSnapshot(item.snapshot);
      $('historyPanel').hidden = true;
    };

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.textContent = 'Delete';
    deleteBtn.onclick = () => {
      const updated = getInvoiceHistory().filter(h => h.id !== item.id);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
      } catch (error) {}
      renderHistory();
    };

    actions.append(viewBtn, deleteBtn);
    row.append(info, actions);
    list.appendChild(row);
  });
}

$('toggleHistory').onclick = () => {
  const panel = $('historyPanel');
  panel.hidden = !panel.hidden;
  if (!panel.hidden) {
    if ($('settingsPanel')) $('settingsPanel').hidden = true;
    renderHistory();
  }
};

$('closeHistory').onclick = () => {
  $('historyPanel').hidden = true;
};

$('logoWrap').onclick = () => $('logoInput').click();
$('logoInput').onchange = event => {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    pushUndo();
    $('customLogo').src = reader.result;
    $('customLogo').hidden = false;
    save();
  };
  reader.readAsDataURL(file);
};

$('signatureInput').onchange = event => {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    pushUndo();
    const image = document.createElement('img');
    image.src = reader.result;
    $('signaturePreview').replaceChildren(image);
    save();
  };
  reader.readAsDataURL(file);
};

let resetArmed = false;
$('reset').onclick = event => {
  if (!resetArmed) {
    resetArmed = true;
    event.target.textContent = 'Click again';
    setTimeout(() => {
      resetArmed = false;
      event.target.textContent = 'Reset';
    }, 3000);
    return;
  }
  pushUndo();
  localStorage.removeItem(STORAGE_KEY);
  location.reload();
};

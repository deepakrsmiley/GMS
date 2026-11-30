const COLUMNS = [
  ['batch', /^(batch|b\.?no|bno)$/i],
  ['expiry', /^exp/i],
  ['manufacturer', /^(mfr|mfg|mkt|manuf)/i],
  ['hsn', /^hsn/i],
  ['product', /^(product|item|description|particular)/i],
  ['packing', /^pack/i],
  ['quantity', /^(qty|quantity)$/i],
  ['free', /^free/i],
  ['rate', /^(rate|price)$/i],
  ['mrp', /^mrp$/i],
  ['discount', /^dis/i],
  ['gst', /^gst/i],
  ['amount', /^(amount|amt|value)$/i],
];

const pad = (n) => String(n).padStart(2, '0');

const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();

const wordsFromTsv = (tsv) => String(tsv || '').split('\n').slice(1).map((row) => {
  const cols = row.split('\t');
  if (cols.length < 12 || Number(cols[0]) !== 5) return null;
  const text = clean(cols.slice(11).join(' '));
  if (!text) return null;
  return {
    text,
    left: Number(cols[6]) || 0,
    top: Number(cols[7]) || 0,
    width: Number(cols[8]) || 8,
    height: Number(cols[9]) || 12,
    confidence: Number(cols[10]) || 0,
  };
}).filter(Boolean);

const clusterRows = (words) => {
  const sorted = [...(words || [])].sort((a, b) => a.top - b.top || a.left - b.left);
  const rows = [];
  sorted.forEach((word) => {
    const mid = word.top + (word.height || 12) / 2;
    let row = null;
    for (let i = rows.length - 1; i >= 0 && i >= rows.length - 4; i -= 1) {
      const band = Math.max(8, Math.min(word.height || 12, rows[i].height || 12) * 0.45);
      if (Math.abs(mid - rows[i].mid) <= band) {
        row = rows[i];
        break;
      }
    }
    if (!row) {
      row = { mid, height: word.height || 12, words: [] };
      rows.push(row);
    }
    row.words.push(word);
    const mids = row.words.map((item) => item.top + (item.height || 12) / 2);
    row.mid = mids.reduce((sum, value) => sum + value, 0) / mids.length;
    row.height = Math.max(...row.words.map((item) => item.height || 12));
  });
  rows.forEach((row) => row.words.sort((a, b) => a.left - b.left));
  return rows.sort((a, b) => a.mid - b.mid);
};

const headerKeys = (row) => {
  const found = new Map();
  row.words.forEach((word) => {
    const text = word.text.replace(/[%:.\s]/g, '');
    COLUMNS.forEach(([key, pattern]) => {
      if (found.has(key)) return;
      if (pattern.test(text) || pattern.test(word.text)) found.set(key, word);
    });
  });
  return found;
};

const columnBounds = (headerMap) => {
  const marks = [...headerMap.entries()]
    .map(([key, word]) => ({ key, center: word.left + (word.width || 0) / 2, left: word.left }))
    .sort((a, b) => a.center - b.center);
  return marks.map((mark, index) => {
    const prev = marks[index - 1];
    const next = marks[index + 1];
    const start = prev ? (prev.center + mark.center) / 2 : 0;
    const end = next ? (mark.center + next.center) / 2 : Number.POSITIVE_INFINITY;
    return { key: mark.key, start, end };
  });
};

const cellText = (words) => clean(words.map((word) => word.text).join(' '));

const numberFrom = (value) => {
  const match = String(value || '').replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  if (!match) return '';
  const number = Number(match[0]);
  return Number.isFinite(number) ? number : '';
};

const expiryFrom = (value) => {
  const text = String(value || '');
  const slash = text.match(/(\d{1,2})\s*[\/\-]\s*(\d{2,4})/);
  if (!slash) return '';
  const month = Number(slash[1]);
  let year = Number(slash[2]);
  if (month < 1 || month > 12) return '';
  if (year < 100) year += 2000;
  if (year < 2000 || year > 2100) return '';
  return `${year}-${pad(month)}`;
};

const dateFrom = (value) => {
  const match = String(value || '').match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (!match) return '';
  const day = Number(match[1]);
  const month = Number(match[2]);
  let year = Number(match[3]);
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  return `${year}-${pad(month)}-${pad(day)}`;
};

const averageConfidence = (words) => {
  if (!words.length) return 0;
  const total = words.reduce((sum, word) => sum + (Number(word.confidence) || 0), 0);
  return Math.round(total / words.length);
};

const isTotalRow = (cells) => /total|grand|cgst|sgst|igst|round\s*off|net/i.test(cells.product || cells.batch || '');

const readInvoiceMeta = (words, headerMid) => {
  const above = words.filter((word) => headerMid == null || word.top < headerMid);
  const pool = above.length ? above : words;
  const gst = (pool.find((word) => /\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]/i.test(word.text.replace(/\s/g, ''))) || {}).text || '';
  const gstNumber = (gst.replace(/\s/g, '').match(/\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]/i) || [''])[0].toUpperCase();

  const labelValue = (labelRe, valueRe) => {
    const labels = pool.filter((word) => labelRe.test(word.text));
    for (const label of labels) {
      const labelMid = label.top + (label.height || 12) / 2;
      const next = pool
        .filter((word) => word !== label && valueRe.test(word.text))
        .filter((word) => Math.abs((word.top + (word.height || 12) / 2) - labelMid) < 28)
        .filter((word) => word.left >= label.left - 4)
        .sort((a, b) => a.left - b.left);
      if (next[0]) return next[0].text;
    }
    return '';
  };

  const invoiceNumber = labelValue(/inv/i, /^[A-Z0-9][A-Z0-9\-\/]{1,}$/i).replace(/[.:]+$/g, '');
  const purchaseDate = dateFrom(labelValue(/date/i, /\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/) || pool.map((word) => word.text).join(' '));

  const nameRow = clusterRows(pool).find((row) => {
    const text = cellText(row.words);
    const letters = text.replace(/[^A-Za-z]/g, '');
    return letters.length >= 8 && !/invoice|gstin|batch|product|phone|mobile/i.test(text);
  });

  return {
    supplierName: nameRow ? cellText(nameRow.words) : '',
    gstNumber,
    invoiceNumber,
    purchaseDate,
  };
};

const summaryNumbers = (rows, headerIndex) => {
  const below = rows.slice(headerIndex + 1);
  const findAmount = (pattern) => {
    const row = below.find((item) => pattern.test(item.words.map((word) => word.text).join(' ')));
    if (!row) return '';
    const numbers = row.words.map((word) => numberFrom(word.text)).filter((value) => value !== '');
    return numbers.length ? numbers[numbers.length - 1] : '';
  };
  return {
    subtotal: findAmount(/sub\s*total|taxable/i),
    cgst: findAmount(/\bcgst\b/i),
    sgst: findAmount(/\bsgst\b/i),
    igst: findAmount(/\bigst\b/i),
    netAmount: findAmount(/net\s*amount|grand\s*total|invoice\s*total|amount\s*payable/i),
  };
};

const anchorPattern = [
  ['batch', /^batch$/i],
  ['expiry', /^exp/i],
  ['manufacturer', /^mfr$/i],
  ['hsn', /^hsn$/i],
  ['product', /^prod/i],
  ['packing', /^pack/i],
  ['quantity', /^(qty|qtv)$/i],
  ['free', /^fre/i],
  ['rate', /^rat/i],
  ['mrp', /^mrp$/i],
  ['discount', /^(dis|disc)$/i],
  ['gst', /^(gst|tax)$/i],
  ['amount', /^(amount|amt)$/i],
];

const matchAnchor = (word) => {
  const text = String(word.text || '').replace(/[%:.\s]/g, '');
  return anchorPattern.find(([, pattern]) => pattern.test(text) || pattern.test(word.text));
};

const fitSlope = (marks) => {
  if (marks.length < 2) return 0;
  const n = marks.length;
  const sx = marks.reduce((sum, word) => sum + word.left, 0);
  const sy = marks.reduce((sum, word) => sum + word.top, 0);
  const sxx = marks.reduce((sum, word) => sum + word.left * word.left, 0);
  const sxy = marks.reduce((sum, word) => sum + word.left * word.top, 0);
  const denom = n * sxx - sx * sx;
  if (!denom) return 0;
  return (n * sxy - sx * sy) / denom;
};

const findHeaderMarks = (words) => {
  const batch = words
    .filter((word) => /^batch$/i.test(word.text.replace(/[%:.\s]/g, '')))
    .sort((a, b) => (b.confidence || 0) - (a.confidence || 0))[0];
  if (!batch) return [];
  const candidates = [];
  words.forEach((word) => {
    if (word.left < batch.left - 30) return;
    const hit = matchAnchor(word);
    if (!hit) return;
    candidates.push({ key: hit[0], word });
  });
  const coreKeys = ['batch', 'expiry', 'manufacturer', 'hsn', 'product', 'packing'];
  const core = [];
  coreKeys.forEach((key) => {
    const choice = candidates
      .filter((item) => item.key === key && Math.abs(item.word.top - batch.top) < 160)
      .sort((a, b) => Math.abs(a.word.top - batch.top) - Math.abs(b.word.top - batch.top))[0];
    if (choice) core.push(choice);
  });
  const slope = fitSlope(core.map((item) => item.word));
  const expectedTop = (left) => batch.top + slope * (left - batch.left);
  const marks = [];
  const seen = new Set();
  candidates.forEach((item) => {
    if (seen.has(item.key)) return;
    const distance = Math.abs(item.word.top - expectedTop(item.word.left));
    if (distance > 48) return;
    seen.add(item.key);
    marks.push(item);
  });
  core.forEach((item) => {
    if (!seen.has(item.key)) marks.push(item);
  });
  return marks.sort((a, b) => a.word.left - b.word.left);
};

const withTailColumns = (marks, words) => {
  const present = new Set(marks.map((mark) => mark.key));
  const tail = ['quantity', 'free', 'rate', 'mrp', 'discount', 'gst', 'amount'].filter((key) => !present.has(key));
  const packing = marks.find((mark) => mark.key === 'packing') || marks[marks.length - 1];
  if (!tail.length || !packing) return marks;
  const slope = fitSlope(marks.map((mark) => mark.word));
  const origin = packing.word.left;
  const band = words.filter((word) => {
    const projected = word.top - slope * (word.left - origin);
    const headerProjected = packing.word.top;
    return Math.abs(projected - headerProjected) < 36 && word.left > packing.word.left + (packing.word.width || 20);
  });
  const right = Math.max(packing.word.left + 520, ...band.map((word) => word.left + (word.width || 10)));
  const start = packing.word.left + (packing.word.width || 40) + 12;
  const width = Math.max(36, (right - start) / tail.length);
  tail.forEach((key, index) => {
    marks.push({
      key,
      word: {
        text: key,
        left: start + index * width,
        top: packing.word.top,
        width: width * 0.9,
        height: packing.word.height || 14,
        confidence: 40,
      },
    });
  });
  return marks.sort((a, b) => a.word.left - b.word.left);
};

const extractInvoiceTable = (words) => {
  const list = Array.isArray(words) ? words.filter((word) => clean(word.text)) : [];
  const realMarks = findHeaderMarks(list);
  const slope = fitSlope(realMarks.map((mark) => mark.word));
  const marks = withTailColumns(realMarks, list);
  const headerMap = new Map(marks.map((mark) => [mark.key, mark.word]));
  const headerScore = realMarks.length;
  const originLeft = marks[0]?.word.left || 0;
  const projected = list.map((word) => ({
    ...word,
    top: word.top - slope * (word.left - originLeft),
  }));
  const rows = clusterRows(projected);
  const headerMid = marks.length
    ? marks.reduce((sum, mark) => sum + (mark.word.top - slope * (mark.word.left - originLeft)), 0) / marks.length
    : null;
  let headerIndex = -1;
  let headerHits = 0;
  rows.forEach((row, index) => {
    const hits = row.words.filter((word) => matchAnchor(word)).length;
    if (hits > headerHits) {
      headerHits = hits;
      headerIndex = index;
    }
  });
  if (headerIndex < 0 && headerMid != null) {
    headerIndex = rows.findIndex((row) => Math.abs(row.mid - headerMid) < 40);
  }
  if (headerScore < 4 || headerIndex < 0) {
    return {
      headerScore,
      items: [],
      ...readInvoiceMeta(list, null),
      subtotal: '',
      cgst: '',
      sgst: '',
      igst: '',
      netAmount: '',
      calculatedAmount: 0,
      totalsMismatch: false,
    };
  }

  const bounds = columnBounds(headerMap);
  const items = [];
  const bodyRows = [];
  rows.slice(headerIndex + 1).forEach((row) => {
    const expiries = row.words.filter((word) => /\d{1,2}\s*[\/\-]\s*\d{2,4}/.test(word.text));
    if (expiries.length < 2) {
      bodyRows.push(row);
      return;
    }
    const ordered = [...expiries].sort((a, b) => a.top - b.top);
    const cut = (ordered[0].top + ordered[1].top) / 2;
    const upper = row.words.filter((word) => word.top < cut);
    const lower = row.words.filter((word) => word.top >= cut);
    [upper, lower].forEach((group) => {
      if (!group.length) return;
      bodyRows.push({
        mid: group.reduce((sum, word) => sum + word.top, 0) / group.length,
        height: Math.max(...group.map((word) => word.height || 12)),
        words: group.sort((a, b) => a.left - b.left),
      });
    });
  });
  bodyRows.forEach((row) => {
    const grouped = {};
    bounds.forEach((bound) => { grouped[bound.key] = []; });
    row.words.forEach((word) => {
      const center = word.left + (word.width || 0) / 2;
      const bound = bounds.find((item) => center >= item.start && center < item.end);
      if (bound) grouped[bound.key].push(word);
    });
    const cells = {};
    bounds.forEach((bound) => { cells[bound.key] = cellText(grouped[bound.key] || []); });
    if (isTotalRow(cells)) return;
    const product = clean(cells.product || '').replace(/^[^A-Za-z]+/, '');
    const medicineName = product.replace(/\s+/g, ' ').trim();
    if (!/[A-Za-z]{3,}/.test(medicineName) || /^(name|product|packing)$/i.test(medicineName) || /sales\s*return/i.test(medicineName)) return;
    const batchNumber = (String(cells.batch || '').match(/[A-Z0-9]{4,}/gi) || []).pop() || '';
    const used = bounds.flatMap((bound) => grouped[bound.key] || []);
    const confidence = averageConfidence(used);
    const quantity = numberFrom(cells.quantity);
    const purchaseRate = numberFrom(cells.rate);
    const amount = numberFrom(cells.amount);
    const expiry = expiryFrom(cells.expiry);
    if (!expiry && quantity === '' && amount === '') return;
    const discount = numberFrom(cells.discount);
    const expected = quantity !== '' && purchaseRate !== ''
      ? Math.round(quantity * purchaseRate * (1 - (Number(discount) || 0) / 100) * 100) / 100
      : '';
    if (!batchNumber && quantity === '' && amount === '') return;
    items.push({
      medicineName,
      batchNumber,
      expiry,
      manufacturer: cells.manufacturer || '',
      hsnCode: (cells.hsn || '').replace(/\s/g, ''),
      packing: cells.packing || '',
      quantity,
      freeQuantity: cells.free === '' ? '' : numberFrom(cells.free),
      purchaseRate,
      mrp: numberFrom(cells.mrp),
      discount,
      gstPercent: numberFrom(cells.gst),
      amount,
      expectedAmount: expected,
      amountMismatch: expected !== '' && amount !== '' && Math.abs(expected - amount) > 1,
      confidence,
      uncertain: confidence > 0 && confidence < 70,
    });
  });

  const meta = readInvoiceMeta(list, rows[headerIndex].mid);
  const totals = summaryNumbers(rows, headerIndex);
  const calculatedAmount = Math.round(items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;
  const net = totals.netAmount === '' ? '' : Number(totals.netAmount);
  const totalsMismatch = net !== '' && Math.abs(net - calculatedAmount) > 1;

  return {
    headerScore,
    items,
    ...meta,
    ...totals,
    calculatedAmount,
    totalsMismatch,
  };
};

module.exports = {
  wordsFromTsv,
  clusterRows,
  extractInvoiceTable,
};

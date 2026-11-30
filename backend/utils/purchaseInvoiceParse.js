const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const SKIP_LINE = /^(tax invoice|gst invoice|invoice|gstin|gst\s*no|phone|mobile|e-?mail|page\b|continued|bank|ifsc|amount in words|authorised|authorized|signature|for\s|grand total|round off|sub\s*total|hsn\b|batch\b|product\b|description|s\.?\s*no|sr\.?\s*no|qty|quantity|rate|mrp|disc|cgst|sgst|igst|total\b)/i;

const normalizeSpace = (value) => String(value || '').replace(/\s+/g, ' ').trim();

const pad = (n) => String(n).padStart(2, '0');

const toIsoDate = (day, month, year) => {
  const y = year < 100 ? 2000 + year : year;
  if (month < 1 || month > 12 || day < 1 || day > 31 || y < 2000 || y > 2100) return '';
  return `${y}-${pad(month)}-${pad(day)}`;
};

const toIsoMonth = (month, year) => {
  const y = year < 100 ? 2000 + year : year;
  if (month < 1 || month > 12 || y < 2000 || y > 2100) return '';
  return `${y}-${pad(month)}`;
};

const findExpiry = (line) => {
  const named = line.match(/\b(?:exp(?:iry)?\.?\s*[:\-]?\s*)(\d{1,2})[\/\-](\d{2,4})\b/i);
  const slash = line.match(/\b(\d{1,2})[\/\-](\d{2,4})\b/);
  const word = line.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\-\/]*(\d{2,4})\b/i);
  const chosen = named || slash;
  if (chosen) {
    const month = Number(chosen[1]);
    const year = Number(chosen[2]);
    if (month >= 1 && month <= 12 && String(chosen[2]).length !== 1) {
      const expiry = toIsoMonth(month, year);
      if (expiry) return { expiry, token: chosen[0] };
    }
  }
  if (word) {
    const expiry = toIsoMonth(MONTHS[word[1].slice(0, 3).toLowerCase()], Number(word[2]));
    if (expiry) return { expiry, token: word[0] };
  }
  return { expiry: '', token: '' };
};

const findInvoiceNumber = (text) => {
  const match = text.match(/invoice\s*(?:no|number|#)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-\/]{2,})/i);
  return match ? match[1].replace(/[.,;]+$/, '') : '';
};

const findPurchaseDate = (text) => {
  const match = text.match(/(?:invoice\s*)?date\s*[:\-]?\s*(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/i)
    || text.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\b/);
  if (!match) return '';
  return toIsoDate(Number(match[1]), Number(match[2]), Number(match[3]));
};

const findSupplierName = (lines) => {
  for (const line of lines.slice(0, 8)) {
    if (SKIP_LINE.test(line)) continue;
    if (/\d{5,}/.test(line)) continue;
    const letters = line.replace(/[^A-Za-z]/g, '');
    if (letters.length >= 4) return line.replace(/[:|-]+$/g, '').trim();
  }
  return '';
};

const pullGst = (line) => {
  const labeled = line.match(/\b(?:gst|tax)\s*[:\-]?\s*(0|5|12|18|28)\s*%?/i);
  if (labeled) return { gst: Number(labeled[1]), token: labeled[0] };
  const percent = line.match(/\b(0|5|12|18|28)\s*%/);
  if (percent) return { gst: Number(percent[1]), token: percent[0] };
  return { gst: '', token: '' };
};

const numberTokens = (line) => {
  const found = [];
  const re = /\d+(?:\.\d+)?/g;
  let match = re.exec(line);
  while (match) {
    found.push({ raw: match[0], value: Number(match[0]), index: match.index });
    match = re.exec(line);
  }
  return found;
};

const assignAmounts = (values) => {
  const nums = values.filter((n) => Number.isFinite(n) && n >= 0);
  if (nums.length < 2) return null;
  let list = nums.slice();
  if (list.length >= 4) {
    const qty = list[0];
    const rate = list[list.length - 3];
    const amount = list[list.length - 1];
    if (qty > 0 && rate > 0 && Math.abs(amount - qty * rate) / (qty * rate) < 0.08) {
      list = list.slice(0, -1);
    }
  }
  if (list.length >= 4) {
    return {
      quantity: list[0],
      freeQuantity: list[1],
      purchaseRate: list[2],
      mrp: list[3],
    };
  }
  if (list.length === 3) {
    return { quantity: list[0], freeQuantity: 0, purchaseRate: list[1], mrp: list[2] };
  }
  return { quantity: list[0], freeQuantity: 0, purchaseRate: list[1], mrp: '' };
};

const lastBatchToken = (text) => {
  const re = /\b(?![0-9]+\b)[A-Z][A-Z0-9]{2,14}\b/g;
  let found = '';
  let match = re.exec(text);
  while (match) {
    found = match[0];
    match = re.exec(text);
  }
  return found;
};

const popTrailingAmounts = (line) => {
  const tokens = String(line || '').split(/\s+/).filter(Boolean);
  const tail = [];
  while (tokens.length) {
    const token = tokens[tokens.length - 1].replace(/,/g, '');
    if (/^\d+(?:\.\d+)?%?$/.test(token)) tail.unshift(tokens.pop());
    else break;
  }
  return { head: tokens.join(' '), tail: tail.join(' ') };
};

const buildItem = ({ nameSource, after, batchNumber, expiry, gstHit }) => {
  let name = String(nameSource || '').replace(/^\d{1,3}[\).\:]?\s+/, ' ');
  name = normalizeSpace(name).replace(/^[\W_]+|[\W_]+$/g, '');
  if (!/[A-Za-z]{3,}/.test(name)) return null;
  const amounts = assignAmounts(numberTokens(after).map((token) => token.value));
  if (!amounts) return null;
  return {
    medicineName: name,
    batchNumber: batchNumber || '',
    expiry: expiry || '',
    quantity: amounts.quantity || '',
    freeQuantity: amounts.freeQuantity || 0,
    purchaseRate: amounts.purchaseRate === '' ? '' : amounts.purchaseRate,
    mrp: amounts.mrp === '' ? '' : amounts.mrp,
    gstPercent: gstHit?.gst === '' || gstHit?.gst == null ? '' : gstHit.gst,
  };
};

const parseItemLine = (original) => {
  const line = normalizeSpace(original);
  if (!line || SKIP_LINE.test(line)) return null;
  const expiryHit = findExpiry(line);
  if (expiryHit.expiry) {
    const expiryAt = line.indexOf(expiryHit.token);
    if (expiryAt < 0) return null;
    const before = line.slice(0, expiryAt);
    let after = line.slice(expiryAt + expiryHit.token.length);
    const gstHit = pullGst(after);
    if (gstHit.token) after = after.replace(gstHit.token, ' ');
    let batchNumber = lastBatchToken(before);
    let nameSource = batchNumber ? before.replace(batchNumber, ' ') : before;
    if (!batchNumber) {
      const tailBatch = after.match(/^\s*([A-Z][A-Z0-9]{2,14})\b/);
      if (tailBatch && !/^\d+$/.test(tailBatch[1])) {
        batchNumber = tailBatch[1];
        after = after.replace(tailBatch[1], ' ');
      }
    }
    const item = buildItem({ nameSource, after, batchNumber, expiry: expiryHit.expiry, gstHit });
    if (!item || !(Number(item.quantity) > 0)) return null;
    return item;
  }

  const split = popTrailingAmounts(line);
  if (numberTokens(split.tail).length < 2) return null;
  const gstHit = pullGst(split.tail);
  const after = gstHit.token ? split.tail.replace(gstHit.token, ' ') : split.tail;
  const batchNumber = lastBatchToken(split.head);
  const nameSource = batchNumber ? split.head.replace(batchNumber, ' ') : split.head;
  const item = buildItem({ nameSource, after, batchNumber, expiry: '', gstHit });
  if (!item || !(Number(item.quantity) > 0)) return null;
  return item;
};

const parsePurchaseInvoiceText = (text, lineList) => {
  const source = String(text || '').replace(/\r/g, '');
  const fallback = source.split('\n').map((line) => line.trim()).filter(Boolean);
  const lines = Array.isArray(lineList) && lineList.length
    ? lineList.map((line) => normalizeSpace(line)).filter(Boolean)
    : fallback;
  const items = [];
  const seen = new Set();
  lines.forEach((line) => {
    const item = parseItemLine(line);
    if (!item) return;
    const key = `${item.medicineName.toLowerCase()}|${item.batchNumber}|${item.quantity}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push(item);
  });
  return {
    supplierName: findSupplierName(lines),
    invoiceNumber: findInvoiceNumber(source),
    purchaseDate: findPurchaseDate(source),
    items,
  };
};

const normalizeMedicineName = (value) => String(value || '')
  .toLowerCase()
  .replace(/\b(tab|tabs|tablet|tablets|cap|caps|capsule|capsules|syp|syrup|inj|injection|mg|ml|gm)\b/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const nameScore = (left, right) => {
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (left.includes(right) || right.includes(left)) return 0.86;
  const a = new Set(left.split(' ').filter((word) => word.length > 2));
  const b = new Set(right.split(' ').filter((word) => word.length > 2));
  if (!a.size || !b.size) return 0;
  let shared = 0;
  a.forEach((word) => { if (b.has(word)) shared += 1; });
  return shared / Math.max(a.size, b.size);
};

const rankMedicines = (printedName, catalog, limit = 4) => {
  const printed = normalizeMedicineName(printedName);
  return (catalog || []).map((medicine) => ({
    medicine,
    score: Math.max(
      nameScore(printed, normalizeMedicineName(medicine.name)),
      nameScore(printed, normalizeMedicineName(medicine.genericName)),
    ),
  }))
    .filter((row) => row.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
};

const matchMedicine = (printedName, catalog) => {
  const printed = normalizeMedicineName(printedName);
  let best = null;
  let score = 0;
  (catalog || []).forEach((medicine) => {
    const current = Math.max(
      nameScore(printed, normalizeMedicineName(medicine.name)),
      nameScore(printed, normalizeMedicineName(medicine.genericName)),
    );
    if (current > score) {
      score = current;
      best = medicine;
    }
  });
  if (!best || score < 0.72) return { medicine: null, score };
  return { medicine: best, score };
};

module.exports = {
  parsePurchaseInvoiceText,
  parseItemLine,
  matchMedicine,
  rankMedicines,
  normalizeMedicineName,
};

const PDFDocument = require('pdfkit');
const { fetchImageBuffer } = require('./pdfBranding');

const GW = 734;
const GH = 499;
const INK = '#111111';
const FOOTER_RULE = 459;
const COL_PCT = [5, 27, 15, 8, 6, 9, 9, 8, 13];
const HEADERS = ['No.', 'Description', 'Batch No.', 'Exp. Date', 'Qty', 'MRP', 'Rate', 'Disc %', 'Amount'];

function resolvePaper(size) {
  const key = String(size || 'A5').toUpperCase().replace(/[\s_-]/g, '');
  if (key === 'A4') return { w: 841.89, h: 595.28, name: 'A4' };
  return { w: 595.28, h: 419.53, name: 'A5' };
}

function makeGeom(paper) {
  const scale = Math.min(paper.w / GW, paper.h / GH);
  return {
    scale,
    ox: (paper.w - GW * scale) / 2,
    oy: (paper.h - GH * scale) / 2,
    name: paper.name,
    w: paper.w,
    h: paper.h,
  };
}
const META_BOTTOM = 170;
const TABLE_TOP = 176;
const FULL_CAP = 14;
const DISCLAIMER = 'PAYMENT IS DUE UPON RECEIPT. ALL DISPUTES ARE SUBJECT TO LOCAL JURISDICTION. MEDICINES ONCE SOLD WILL NOT BE TAKEN BACK.';

const money = (n) => Number(n || 0).toFixed(2);

const ones = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE',
  'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
const tens = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];

function conv(n) {
  if (n < 20) return ones[n];
  if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ` ${ones[n % 10]}` : '');
  if (n < 1000) return `${ones[Math.floor(n / 100)]} HUNDRED${n % 100 ? ` ${conv(n % 100)}` : ''}`;
  if (n < 100000) return `${conv(Math.floor(n / 1000))} THOUSAND${n % 1000 ? ` ${conv(n % 1000)}` : ''}`;
  if (n < 10000000) return `${conv(Math.floor(n / 100000))} LAKH${n % 100000 ? ` ${conv(n % 100000)}` : ''}`;
  return `${conv(Math.floor(n / 10000000))} CRORE${n % 10000000 ? ` ${conv(n % 10000000)}` : ''}`;
}

function rupeesInWords(num) {
  const rounded = Math.round(Number(num) || 0);
  if (rounded <= 0) return 'Rupees Zero Only.';
  const phrase = conv(rounded).toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());
  return `Rupees ${phrase} Only.`;
}

function fmtDateTime(d) {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '—';
  const day = String(dt.getDate()).padStart(2, '0');
  const mon = String(dt.getMonth() + 1).padStart(2, '0');
  let h = dt.getHours();
  const min = String(dt.getMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${day}-${mon}-${dt.getFullYear()} ${h}:${min} ${ap}`;
}

function fmtDate(d) {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '—';
  return `${String(dt.getDate()).padStart(2, '0')}-${String(dt.getMonth() + 1).padStart(2, '0')}-${dt.getFullYear()}`;
}

function fmtExp(d) {
  if (!d) return '';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  return `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getFullYear()).slice(-2)}`;
}

function formatAddress(address) {
  if (!address) return '—';
  if (typeof address === 'string') return address.trim() || '—';
  const line = [address.street, address.city, address.state, address.pincode].filter(Boolean).join(', ');
  return line || '—';
}

function billHeading(bill) {
  const ip = bill?.billType === 'ip' || bill?.ipAdmission?.admissionNumber || bill?.ipAdmission?._id;
  if (ip) return ['IN PATIENT BILL', 'IP Bill'];
  if (bill?.billType === 'lab') return ['LABORATORY BILL', 'Lab Bill'];
  if (bill?.billType === 'pharmacy') return ['PHARMACY OUT PATIENT SALE', 'Retail Sale'];
  if (bill?.billType === 'package') return ['PACKAGE BILL', 'Package Bill'];
  return ['OUT PATIENT BILL', 'OP Bill'];
}

function patientTypeLabel(bill, net) {
  if (bill?.status === 'cancelled') return 'Cancelled';
  if (bill?.paymentMode === 'insurance' || bill?.insuranceClaim?.provider) return 'Insurance';
  const due = bill?.dueAmount != null ? Number(bill.dueAmount) : null;
  if (bill?.status === 'paid' || due === 0) return 'Cash';
  if (due > 0) return 'Credit';
  const paid = Number(bill?.paidAmount) || 0;
  return paid + 0.009 < net ? 'Credit' : 'Cash';
}

function lineDiscount(item) {
  const qty = Number(item.quantity) || 0;
  const rate = Number(item.unitPrice) || 0;
  const gross = qty * rate;
  const discAmt = Number(item.discountAmount) || 0;
  if (discAmt > 0) return Math.min(discAmt, gross);
  return gross * ((Number(item.discountPercent) || 0) / 100);
}

function lastCapacity(totalRowCount) {
  const headH = 22;
  const rowH = 18;
  const boxH = Math.max(1, totalRowCount) * 16;
  const maxTableBottom = 420 - 8 - boxH;
  return Math.max(1, Math.floor((maxTableBottom - TABLE_TOP - headH) / rowH));
}

function paginateItems(items, lastCap) {
  const last = Math.max(1, lastCap);
  if (!items.length) return [[]];
  if (items.length <= last) return [items.slice()];
  const pages = [];
  let index = 0;
  while (index < items.length) {
    const remaining = items.length - index;
    if (remaining <= last) {
      pages.push(items.slice(index));
      break;
    }
    if (remaining <= FULL_CAP) {
      pages.push(items.slice(index));
      pages.push([]);
      break;
    }
    pages.push(items.slice(index, index + FULL_CAP));
    index += FULL_CAP;
  }
  return pages;
}

function prepareBill(bill) {
  const [title, typeLabel] = billHeading(bill);
  const items = (bill.items || []).map((it) => {
    const qty = Number(it.quantity) || 0;
    const rate = Number(it.unitPrice) || 0;
    const amount = Math.max(qty * rate - lineDiscount(it), 0);
    return {
      description: it.description || it.name || it.genericName || '—',
      batch: it.batchNumber || it.batch || '',
      expiry: fmtExp(it.expiryDate),
      qty: Number.isInteger(qty) ? String(qty) : money(qty),
      mrp: money(it.mrp != null ? it.mrp : rate),
      rate: money(rate),
      disc: money(it.discountPercent),
      amount: money(amount),
      amountValue: amount,
      gst: Number(it.gstAmount) || (qty * rate * (Number(it.gstPercent) || 0) / 100),
    };
  });
  const itemsTotal = items.reduce((sum, it) => sum + it.amountValue, 0);
  const gst = bill.totalGST != null
    ? Number(bill.totalGST)
    : items.reduce((sum, it) => sum + it.gst, 0);
  const billDiscount = Number(bill.discountAmount) || 0;
  const computed = itemsTotal - billDiscount + gst;
  const net = bill.totalAmount != null ? Number(bill.totalAmount) : computed;
  const roundOff = Number((net - computed).toFixed(2));
  const advanceList = Array.isArray(bill.advanceLines)
    ? bill.advanceLines.filter((row) => Number(row.amount) > 0)
    : [];
  const advance = advanceList.length
    ? advanceList.reduce((sum, row) => sum + Number(row.amount || 0), 0)
    : (Number(bill.advanceAmount) || 0);
  const paid = Number(bill.paidAmount) || 0;
  const balance = Math.max(net - advance - paid, 0);
  const totalRows = [
    { label: 'Total Amount', value: money(itemsTotal) },
    { label: 'Discount (-)', value: money(billDiscount) },
  ];
  if (Math.abs(gst) > 0.009) totalRows.push({ label: 'GST', value: money(gst) });
  totalRows.push(
    { label: 'Round Off', value: money(roundOff) },
    { label: 'Net Amount', value: money(net), strong: true },
  );
  if (advance > 0.009) totalRows.push({ label: 'Advance (-)', value: money(advance) });
  if (advance > 0.009 || (paid > 0.009 && balance > 0.009)) {
    if (paid > 0.009) totalRows.push({ label: 'Amount Paid', value: money(paid) });
    totalRows.push({ label: 'Balance Due', value: money(balance), strong: true });
  }
  const pages = paginateItems(items, lastCapacity(totalRows.length));
  const preparedBy = (bill.createdBy && typeof bill.createdBy === 'object' && bill.createdBy.name)
    || (bill.billType === 'pharmacy' ? 'Pharmacy' : 'Billing');
  return {
    title,
    typeLabel,
    items,
    pages,
    totalRows,
    net,
    preparedBy,
    when: bill.createdAt || bill.billDate || new Date(),
    patientType: patientTypeLabel(bill, net),
    words: rupeesInWords(net),
  };
}

const X = (g, n) => g.ox + n * g.scale;
const Y = (g, top) => g.oy + top * g.scale;

function strokeInk(doc) {
  doc.lineWidth(0.6).strokeColor(INK);
}

function hline(doc, g, x1, x2, top) {
  strokeInk(doc);
  doc.moveTo(X(g, x1), Y(g, top)).lineTo(X(g, x2), Y(g, top)).stroke();
}

function vline(doc, g, x, top, height) {
  strokeInk(doc);
  doc.moveTo(X(g, x), Y(g, top)).lineTo(X(g, x), Y(g, top + height)).stroke();
}

function rectTop(doc, g, left, top, width, height) {
  return doc.rect(X(g, left), Y(g, top), width * g.scale, height * g.scale);
}

function textAt(doc, g, str, left, top, size, opts = {}) {
  doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size * g.scale).fillColor(INK);
  doc.text(String(str ?? ''), X(g, left), Y(g, top), {
    width: (opts.width || 80) * g.scale,
    align: opts.align || 'left',
    lineBreak: false,
  });
}

function columnEdges(left, width) {
  const edges = [left];
  let cursor = left;
  COL_PCT.forEach((pct) => {
    cursor += width * pct / 100;
    edges.push(cursor);
  });
  edges[edges.length - 1] = left + width;
  return edges;
}

function drawPage(doc, g, model, bill, branding, pageItems, startIndex, pageNo, pageCount, isLast, logo) {
  const left = 10;
  const right = 724;
  const width = right - left;
  const cols = columnEdges(left, width);
  const totalsW = width * 0.29;
  const totalsX = right - totalsW;

  strokeInk(doc);
  rectTop(doc, g, 1, 1, GW - 2, GH - 2).stroke();

  const sideW = width * (1 / 3.6);
  const midW = width - sideW * 2;
  const leftCol = left;
  const midCol = left + sideW;
  const rightCol = left + sideW + midW;
  if (logo) {
    try {
      doc.image(logo, X(g, leftCol + 2), Y(g, 8), { fit: [52 * g.scale, 52 * g.scale] });
    } catch { /* logo is optional */ }
  }

  textAt(doc, g, String(branding.hospitalName || 'Hospital').toUpperCase(), midCol, 8, 15, { width: midW, align: 'center', bold: true });
  if (branding.address) textAt(doc, g, branding.address, midCol, 30, 8, { width: midW, align: 'center' });
  textAt(doc, g, model.title, midCol, 48, 11, { width: midW, align: 'center', bold: true });
  const contactX = rightCol + 2;
  const contactLabelW = 48;
  const contactColonX = contactX + contactLabelW;
  const contactValueX = contactColonX + 10;
  const contactValueW = Math.max(40, right - contactValueX);
  const drawContact = (label, value, top, size = 9) => {
    textAt(doc, g, label, contactX, top, size, { width: contactLabelW, bold: true });
    textAt(doc, g, ':', contactColonX, top, size, { width: 10, align: 'center', bold: true });
    textAt(doc, g, value || '—', contactValueX, top, size, { width: contactValueW });
    return top + 13;
  };
  let contactTop = 10;
  contactTop = drawContact('DL No.', branding.drugLicenseNumber, contactTop);
  contactTop = drawContact('GSTIN', branding.gstNumber, contactTop);
  drawContact('Phone', branding.phone, contactTop);

  hline(doc, g, 1, 733, 78);

  const metaTop = 86;
  const metaRow = 16;
  const metaRows = [
    ['Patient Name', (bill.patient?.name || 'WALK-IN CUSTOMER').toUpperCase(), 'Bill No.', bill.billNumber || '—'],
    ['Doctor Name', bill.doctor?.name || '—', 'Bill Date', fmtDateTime(model.when)],
    ['Address', formatAddress(bill.patient?.address), 'Due Date', fmtDate(model.when)],
    ['', '', 'Patient Type', model.patientType],
    ['', '', 'Bill Type', model.typeLabel],
  ];
  const mid = left + width / 2;
  metaRows.forEach((row, i) => {
    const top = metaTop + i * metaRow;
    if (row[0]) {
      textAt(doc, g, row[0], left, top, 10, { width: 108, bold: true });
      textAt(doc, g, ':', left + 108, top, 10, { width: 14, align: 'center', bold: true });
      textAt(doc, g, row[1], left + 124, top, 10, { width: mid - left - 132 });
    }
    textAt(doc, g, row[2], mid + 12, top, 10, { width: 108, bold: true });
    textAt(doc, g, ':', mid + 120, top, 10, { width: 14, align: 'center', bold: true });
    textAt(doc, g, row[3], mid + 136, top, 10, { width: right - (mid + 140) });
  });
  vline(doc, g, mid, 78, META_BOTTOM - 78);
  hline(doc, g, 1, 733, META_BOTTOM);

  const tableTop = TABLE_TOP;
  const headH = 22;
  const rowH = 18;
  const tableH = headH + Math.max(pageItems.length, 1) * rowH;
  strokeInk(doc);
  rectTop(doc, g, left, tableTop, width, headH).fillAndStroke('#f0f0f0', INK);
  cols.forEach((col) => vline(doc, g, col, tableTop, tableH));
  hline(doc, g, left, right, tableTop);
  hline(doc, g, left, right, tableTop + headH);
  hline(doc, g, left, right, tableTop + tableH);
  pageItems.forEach((_, i) => hline(doc, g, left, right, tableTop + headH + (i + 1) * rowH));
  if (!pageItems.length) hline(doc, g, left, right, tableTop + headH + rowH);

  HEADERS.forEach((label, i) => {
    textAt(doc, g, label, cols[i], tableTop + 6, 8.5, { width: cols[i + 1] - cols[i], align: 'center', bold: true });
  });

  pageItems.forEach((item, i) => {
    const top = tableTop + headH + i * rowH + 4;
    const cells = [String(startIndex + i + 1), item.description, item.batch, item.expiry, item.qty, item.mrp, item.rate, item.disc, item.amount];
    cells.forEach((value, c) => {
      const colW = cols[c + 1] - cols[c];
      const align = c <= 1 ? 'left' : (c <= 3 ? 'center' : 'right');
      const pad = 4;
      textAt(doc, g, value, cols[c] + pad, top, 9, { width: colW - pad * 2, align });
    });
  });

  if (isLast) {
    const boxTop = tableTop + tableH + 8;
    const lineH = 16;
    const boxH = model.totalRows.length * lineH;
    strokeInk(doc);
    rectTop(doc, g, totalsX, boxTop, totalsW, boxH).stroke();
    model.totalRows.forEach((row, i) => {
      const top = boxTop + i * lineH + 3;
      textAt(doc, g, row.label, totalsX + 6, top, 9, { width: totalsW * 0.58, bold: !!row.strong });
      textAt(doc, g, row.value, totalsX + totalsW * 0.52, top, 9, { width: totalsW * 0.44, align: 'right', bold: true });
      if (i < model.totalRows.length - 1) hline(doc, g, totalsX, right, boxTop + (i + 1) * lineH);
    });
    const signTop = signAnchor(tableTop, tableH, model.totalRows.length) - 28;
    textAt(doc, g, `No. Of Items : ${model.items.length}`, left, signTop, 10, { width: totalsX - left - 8 });
    textAt(doc, g, `Prepared By : ${model.preparedBy}`, totalsX, signTop, 10, { width: totalsW });
    textAt(doc, g, `Amount in Words : ${model.words}`, left, signTop + 16, 10, { width: totalsX - left - 8 });
    textAt(doc, g, 'Authorised Signatory :', totalsX, signTop + 16, 10, { width: totalsW });
  } else {
    textAt(doc, g, 'Continued on next page', left, tableTop + tableH + 8, 10, { width: 220 });
  }

  const footTop = Math.max(FOOTER_RULE, (isLast ? signAnchor(tableTop, tableH, model.totalRows.length) : tableTop + tableH + 28));
  hline(doc, g, 1, 733, footTop);
  textAt(doc, g, DISCLAIMER, 10, footTop + 6, 7.5, { width: 560, bold: true });
  textAt(doc, g, `Page ${pageNo} of ${pageCount}`, 575, footTop + 6, 8, { width: 148, align: 'right', bold: true });
}

function signAnchor(tableTop, tableH, totalRowCount) {
  const boxTop = tableTop + tableH + 8;
  const boxH = totalRowCount * 16;
  return Math.max(boxTop + boxH + 28, 452);
}

/**
 * Hospital bill on A5 landscape, same sheet as the outpatient bill used at the counter.
 * @param {object} bill
 * @param {import('stream').Writable} res
 * @param {object} branding
 */
async function loadLogo(logo) {
  if (!logo || typeof logo !== 'string') return null;
  try {
    if (logo.startsWith('data:')) {
      const payload = logo.split(',')[1];
      return payload ? Buffer.from(payload, 'base64') : null;
    }
    return await fetchImageBuffer(logo);
  } catch {
    return null;
  }
}

const generateGmsBillPdf = async (bill, res, branding, options = {}) => {
  const paper = resolvePaper(options.size);
  const geom = makeGeom(paper);
  const model = prepareBill(bill || {});
  const logo = await loadLogo(branding?.logo);
  const doc = new PDFDocument({
    size: [paper.w, paper.h],
    margin: 0,
    autoFirstPage: false,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename=invoice-${bill.billNumber || 'bill'}-${paper.name}.pdf`);
  doc.pipe(res);

  let running = 0;
  model.pages.forEach((pageItems, index) => {
    doc.addPage({ size: [paper.w, paper.h], margin: 0 });
    drawPage(
      doc,
      geom,
      model,
      bill,
      branding || {},
      pageItems,
      running,
      index + 1,
      model.pages.length,
      index === model.pages.length - 1,
      logo,
    );
    running += pageItems.length;
  });

  doc.end();
};

module.exports = {
  generateGmsBillPdf,
  prepareBill,
  paginateItems,
  rupeesInWords,
};

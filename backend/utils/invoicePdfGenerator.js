const PDFDocument = require('pdfkit');
const brandingService = require('../services/brandingService');
const { formatPaymentBreakdown } = require('./billItems');
const { generateGmsBillPdf } = require('./gmsBillPdf');

const BLUE = '#4338ca';
const TEXT_DARK = '#111827';
const TEXT_MUTED = '#374151';

/** Readable layouts for both paper sizes */
const LAYOUTS = {
  A4: {
    size: 'A4',
    width: 595.28,
    height: 841.89,
    margin: 42,
    logo: 64,
    fonts: {
      hospital: 22,
      tagline: 12,
      contact: 11,
      title: 16,
      section: 13,
      boxTitle: 12,
      body: 12.5,
      table: 12,
      small: 11,
      total: 15,
      watermark: 64,
    },
    rowH: 20,
    thH: 24,
    summaryW: 230,
    labelW: 92,
  },
  A5: {
    size: 'A5',
    width: 419.53,
    height: 595.28,
    margin: 26,
    logo: 52,
    fonts: {
      hospital: 18,
      tagline: 11,
      contact: 10,
      title: 13,
      section: 11.5,
      boxTitle: 11,
      body: 11.5,
      table: 11,
      small: 10,
      total: 13,
      watermark: 42,
    },
    rowH: 18,
    thH: 22,
    summaryW: 175,
    labelW: 78,
  },
  /** Landscape A5: same width as A4, short page. Mukilan Clinic bills only. */
  A5L: {
    size: 'A5',
    layout: 'landscape',
    width: 595.28,
    height: 419.53,
    margin: 18,
    logo: 40,
    fonts: {
      hospital: 16,
      tagline: 9,
      contact: 8.5,
      title: 12,
      section: 10,
      boxTitle: 9,
      body: 9,
      table: 9,
      small: 8,
      total: 11,
      watermark: 36,
    },
    rowH: 14,
    thH: 16,
    summaryW: 200,
    labelW: 72,
  },
};

const resolveLayout = (size) => {
  const raw = String(size || 'A4').toUpperCase().replace(/[\s_-]/g, '');
  const key = raw === 'A5L' || raw === 'A5LANDSCAPE' ? 'A5L' : raw === 'A5' ? 'A5' : 'A4';
  const L = LAYOUTS[key];
  return {
    ...L,
    layout: L.layout || 'portrait',
    contentWidth: L.width - L.margin * 2,
    bottomLimit: L.height - (key === 'A5L' ? 28 : key === 'A5' ? 44 : 56),
  };
};

const CATEGORY_LABELS = {
  Consultation: 'Consultation',
  Pharmacy: 'Pharmacy Charges',
  Laboratory: 'Lab Charges',
  Admission: 'Admission',
  Room: 'Room Charges',
  ICU: 'ICU Charges',
  Procedure: 'Procedures',
  Nursing: 'Nursing Charges',
  Miscellaneous: 'Miscellaneous',
};

const TYPE_CATEGORY_MAP = {
  consultation: 'Consultation',
  medicine: 'Pharmacy',
  lab: 'Laboratory',
  admission: 'Admission',
  room: 'Room',
  nursing: 'Nursing',
  procedure: 'Procedure',
  other: 'Miscellaneous',
};

const fmt = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A');
const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }) : 'N/A');
const fmtDateTime = (d) => (d ? `${fmtDate(d)} ${fmtTime(d)}` : 'N/A');

const hexToRgb = (hex) => {
  const h = (hex || BLUE).replace('#', '');
  if (h.length !== 6) return [0.12, 0.25, 0.69];
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
};

const getItemCategory = (item) => {
  if (item.category) return CATEGORY_LABELS[item.category] || item.category;
  const cat = TYPE_CATEGORY_MAP[item.type] || 'Miscellaneous';
  if (item.type === 'room' && /icu/i.test(item.description || '')) return 'ICU Charges';
  return CATEGORY_LABELS[cat] || cat;
};

const getPaymentStatusLabel = (bill) => {
  if (bill.status === 'paid') return 'PAID';
  if (bill.status === 'partial') return 'PARTIAL';
  if (bill.status === 'cancelled') return 'CANCELLED';
  return 'UNPAID';
};

const buildInvoiceContext = (bill) => {
  let watermark = 'UNPAID';
  if (bill.status === 'paid' || bill.dueAmount === 0) watermark = 'PAID';
  else if (bill.status === 'partial') watermark = 'PARTIAL';
  const opIp = bill.ipAdmission?.admissionNumber || bill.opRegistration?.tokenNumber
    || (bill.billType === 'ip' ? 'IP' : bill.billType === 'op' ? 'OP' : 'N/A');

  let subtotal = 0;
  let totalGST = 0;
  (bill.items || []).forEach((item) => {
    subtotal += (item.quantity || 1) * (item.unitPrice || 0);
    totalGST += item.gstAmount || ((item.quantity || 1) * (item.unitPrice || 0) * ((item.gstPercent || 0) / 100));
  });

  return { watermark, opIp, subtotal, totalGST };
};

/**
 * @param {object} bill
 * @param {object} res
 * @param {object} [branding]
 * @param {{ size?: 'A4'|'A5'|'A5L' }} [options]
 */
const generatePremiumInvoicePDF = async (bill, res, branding, options = {}) => {
  const b = branding || await brandingService.getBranding();
  await generateGmsBillPdf(bill, res, b, options);
};

const generatePremiumThermalPrint = async (bill, res, branding) => {
  const b = branding || await brandingService.getBranding();
  const rgb = hexToRgb(b.primaryColor || BLUE);
  const { opIp, subtotal, totalGST, watermark } = buildInvoiceContext(bill);

  const doc = new PDFDocument({ margin: 10, size: [226, 780] });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename=thermal-${bill.billNumber}.pdf`);
  doc.pipe(res);

  doc.fontSize(12).font('Times-Bold').fillColor(rgb)
    .text(b.hospitalName, { align: 'center', width: 206 });
  if (b.phone) doc.fontSize(9).font('Times-Roman').fillColor(TEXT_MUTED).text(`Ph: ${b.phone}`, { align: 'center' });
  if (b.drugLicenseNumber) doc.fontSize(8).font('Times-Roman').fillColor(TEXT_MUTED).text(`DL No: ${b.drugLicenseNumber}`, { align: 'center' });
  doc.moveDown(0.2);
  doc.moveTo(10, doc.y).lineTo(216, doc.y).strokeColor(rgb).stroke();
  doc.moveDown(0.3);

  doc.fontSize(10).font('Times-Bold').fillColor(rgb).text(watermark, { align: 'center' });
  doc.fontSize(9).font('Times-Roman').fillColor(TEXT_DARK);
  doc.text(`Bill: ${bill.billNumber}`);
  doc.text(`Date: ${fmtDate(bill.createdAt)}`);
  doc.text(`Time: ${fmtTime(bill.createdAt)}`);
  doc.text(`Patient: ${bill.patient?.name || 'N/A'}`);
  doc.text(`UHID: ${bill.patient?.patientId || 'N/A'}`);
  doc.text(`Age/Sex: ${bill.patient?.age ?? 'N/A'} / ${bill.patient?.gender || 'N/A'}`);
  doc.text(`Phone: ${bill.patient?.phone || 'N/A'}`);
  doc.text(`OP/IP: ${opIp}`);
  doc.moveDown(0.2);
  doc.moveTo(10, doc.y).lineTo(216, doc.y).dash(2).stroke().undash();
  doc.moveDown(0.2);

  (bill.items || []).forEach((item, i) => {
    const amt = (item.quantity || 1) * (item.unitPrice || 0);
    doc.fontSize(9.5).font('Times-Roman').fillColor(rgb).text(`${i + 1}. ${getItemCategory(item)}`);
    doc.font('Times-Roman').fillColor(TEXT_DARK).text(`${item.genericName || item.description || item.name || ''}`);
    doc.text(`  ${item.quantity || 1} x ${fmt(item.unitPrice)} = ${fmt(amt)}`);
  });

  doc.moveDown(0.2);
  doc.moveTo(10, doc.y).lineTo(216, doc.y).dash(2).stroke().undash();
  doc.moveDown(0.2);
  doc.fontSize(8).fillColor(TEXT_DARK);
  doc.text(`Subtotal: ${fmt(subtotal)}`);
  doc.text(`GST: ${fmt(totalGST)}`);
  if (bill.discount > 0) doc.text(`Discount: -${fmt(bill.discountAmount)}`);
  const { advanceDisplayLines, sumLines, balanceAfterAdvance } = require('./ipAdvance');
  const thermalAdvances = advanceDisplayLines(bill);
  const thermalAdvance = sumLines(thermalAdvances);
  const thermalBalance = balanceAfterAdvance(bill, thermalAdvances);
  doc.fontSize(12).font('Times-Bold').fillColor(rgb).text(`BILL TOTAL: ${fmt(bill.totalAmount)}`);
  doc.fontSize(9).font('Times-Roman').fillColor(TEXT_DARK);
  thermalAdvances.forEach((line) => {
    const when = line.paidAt ? fmtDate(line.paidAt) : '';
    doc.text(`Advance${when ? ` ${when}` : ''}: -${fmt(line.amount)}`);
  });
  if (thermalAdvance > 0 && thermalAdvances.length > 1) doc.text(`Advance Paid: -${fmt(thermalAdvance)}`);
  doc.text(`Paid: ${fmt(bill.paidAmount)} | Balance Due: ${fmt(thermalBalance)}`);
  doc.text(`Mode: ${formatPaymentBreakdown(bill)}`);
  doc.moveDown(0.4);
  doc.fontSize(8).fillColor(TEXT_MUTED).text(b.footerNote || 'Thank you!', { align: 'center' });

  doc.end();
};

module.exports = {
  generatePremiumInvoicePDF,
  generatePremiumThermalPrint,
  CATEGORY_LABELS,
  getItemCategory,
  getPaymentStatusLabel,
  resolveLayout,
  fmt,
  fmtDate,
  fmtTime,
  fmtDateTime,
};

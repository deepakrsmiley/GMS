const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePurchaseInvoiceText, matchMedicine } = require('../utils/purchaseInvoiceParse');

const SAMPLE = `
TAX INVOICE
Mettala Medical Agencies
Invoice No : INV-1182
Date : 28/11/2026
1 DOLO 650 TABLET DLT221 08/27 10 1 18.50 32.00 5% 203.50
2 AZITHROMYCIN 500 AZ9K 12/2026 5 0 42.00 78.00 12% 235.20
Grand Total 438.70
`;

test('reads supplier, invoice number, date, and medicine lines from invoice text', () => {
  const parsed = parsePurchaseInvoiceText(SAMPLE);
  assert.equal(parsed.invoiceNumber, 'INV-1182');
  assert.equal(parsed.purchaseDate, '2026-11-28');
  assert.match(parsed.supplierName, /Mettala Medical Agencies/);
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].medicineName.includes('DOLO'), true);
  assert.equal(parsed.items[0].batchNumber, 'DLT221');
  assert.equal(parsed.items[0].expiry, '2027-08');
  assert.equal(parsed.items[0].quantity, 10);
  assert.equal(parsed.items[0].freeQuantity, 1);
  assert.equal(parsed.items[0].purchaseRate, 18.5);
  assert.equal(parsed.items[0].gstPercent, 5);
  assert.equal(parsed.items[1].expiry, '2026-12');
  assert.equal(parsed.items[1].quantity, 5);
});

test('keeps a medicine line in the preview when expiry was not read', () => {
  const parsed = parsePurchaseInvoiceText('PARACETAMOL 500 TAB PCM1 20 12.50 25.00');
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].medicineName.includes('PARACETAMOL'), true);
  assert.equal(parsed.items[0].batchNumber, 'PCM1');
  assert.equal(parsed.items[0].expiry, '');
  assert.equal(parsed.items[0].quantity, 20);
  assert.equal(parsed.items[0].purchaseRate, 12.5);
});

test('matches a printed name to the medicine master when the words overlap', () => {
  const catalog = [
    { _id: '1', name: 'Dolo 650 Tablet', genericName: 'Paracetamol' },
    { _id: '2', name: 'Azithromycin 500 Capsule', genericName: 'Azithromycin' },
  ];
  const hit = matchMedicine('DOLO 650 TABLET', catalog);
  assert.equal(String(hit.medicine._id), '1');
  const miss = matchMedicine('COUGH SYRUP', catalog);
  assert.equal(miss.medicine, null);
});

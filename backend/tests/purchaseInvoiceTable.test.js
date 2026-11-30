const test = require('node:test');
const assert = require('node:assert/strict');
const { extractInvoiceTable } = require('../utils/purchaseInvoiceTable');

const word = (text, left, top, width = 40) => ({
  text,
  left,
  top,
  width,
  height: 14,
  confidence: 90,
});

test('reads a supplier invoice by column position, including a product name after the expiry', () => {
  const headerY = 80;
  const rowY = 110;
  const words = [
    word('SRI LAKSHMI PHARMACEUTICALS', 20, 10, 220),
    word('Inv', 640, 20, 30),
    word('1333', 690, 20, 40),
    word('Date', 760, 20, 36),
    word('22/07/2026', 810, 20, 80),
    word('Batch', 10, headerY, 50),
    word('EXP.DT', 80, headerY, 50),
    word('MFR', 150, headerY, 40),
    word('HSN', 210, headerY, 50),
    word('Product', 300, headerY, 70),
    word('Packing', 470, headerY, 60),
    word('Qty', 550, headerY, 30),
    word('Free', 600, headerY, 36),
    word('Rate', 660, headerY, 40),
    word('MRP', 730, headerY, 40),
    word('Dis%', 790, headerY, 40),
    word('GST%', 850, headerY, 40),
    word('Amount', 920, headerY, 60),
    word('5527125', 10, rowY, 60),
    word('09/28', 80, rowY, 46),
    word('ALKEM', 150, rowY, 50),
    word('30049099', 210, rowY, 70),
    word('ALKALYN', 300, rowY, 70),
    word('SYRUP', 375, rowY, 50),
    word('100ML', 470, rowY, 50),
    word('10', 550, rowY, 24),
    word('0', 600, rowY, 16),
    word('19.05', 660, rowY, 44),
    word('26.00', 730, rowY, 44),
    word('0', 790, rowY, 16),
    word('5', 850, rowY, 16),
    word('190.50', 920, rowY, 56),
  ];

  const table = extractInvoiceTable(words);
  assert.equal(table.headerScore >= 8, true);
  assert.equal(table.items.length, 1);
  assert.equal(table.items[0].medicineName, 'ALKALYN SYRUP');
  assert.equal(table.items[0].batchNumber, '5527125');
  assert.equal(table.items[0].expiry, '2028-09');
  assert.equal(table.items[0].manufacturer, 'ALKEM');
  assert.equal(table.items[0].hsnCode, '30049099');
  assert.equal(table.items[0].packing, '100ML');
  assert.equal(table.items[0].quantity, 10);
  assert.equal(table.items[0].freeQuantity, 0);
  assert.equal(table.items[0].purchaseRate, 19.05);
  assert.equal(table.items[0].mrp, 26);
  assert.equal(table.items[0].gstPercent, 5);
  assert.equal(table.items[0].amount, 190.5);
  assert.equal(table.items[0].amountMismatch, false);
  assert.equal(table.invoiceNumber, '1333');
  assert.equal(table.purchaseDate, '2026-07-22');
});

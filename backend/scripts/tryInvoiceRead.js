const fs = require('fs');
const { readInvoiceImage } = require('../utils/purchaseInvoiceOcr');

(async () => {
  const file = process.argv[2];
  const buffer = fs.readFileSync(file);
  const started = Date.now();
  const result = await readInvoiceImage(buffer, 'image/jpeg');
  const table = result.table || {};
  console.log(JSON.stringify({
    ms: Date.now() - started,
    rotation: result.rotation,
    readError: result.readError || '',
    headerScore: table.headerScore,
    invoiceNumber: table.invoiceNumber,
    purchaseDate: table.purchaseDate,
    netAmount: table.netAmount,
    calculatedAmount: table.calculatedAmount,
    totalsMismatch: table.totalsMismatch,
    count: (table.items || []).length,
    items: (table.items || []).map((item) => ({
      name: item.medicineName,
      batch: item.batchNumber,
      expiry: item.expiry,
      qty: item.quantity,
      rate: item.purchaseRate,
      mrp: item.mrp,
      gst: item.gstPercent,
      amount: item.amount,
      confidence: item.confidence,
    })),
  }, null, 2));
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

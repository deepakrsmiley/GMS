const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const asyncHandler = require('../utils/asyncHandler');
const ErrorResponse = require('../utils/errorResponse');
const purchaseService = require('../services/purchaseService');
const Medicine = require('../models/Medicine');
const { isMettalaHospital } = require('../utils/hospitalA');
const { parsePurchaseInvoiceText, rankMedicines } = require('../utils/purchaseInvoiceParse');
const { readInvoiceImage } = require('../utils/purchaseInvoiceOcr');

const invoiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 6 },
  fileFilter: (_req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase();
    const mimeOk = /^image\/(jpe?g|png|webp)$/i.test(file.mimetype) || file.mimetype === 'application/pdf';
    const extOk = /\.(jpe?g|png|webp|pdf)$/i.test(name);
    if (mimeOk || extOk) {
      cb(null, true);
      return;
    }
    cb(new Error('Upload a JPG, PNG, or PDF invoice'));
  },
});

const run = (fn, status = 200) => asyncHandler(async (req, res, next) => {
  try {
    const data = await fn(req);
    res.status(status).json({ success: true, data });
  } catch (err) {
    next(new ErrorResponse(err.message || 'Purchase request failed', err.statusCode || 500));
  }
});

exports.getMeta = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    data: { reasons: purchaseService.RETURN_REASONS },
  });
});

exports.createPurchase = run((req) => purchaseService.createPurchase(req), 201);

exports.importInvoicePreview = (req, res, next) => {
  invoiceUpload.array('invoice', 6)(req, res, (uploadErr) => {
    if (uploadErr) {
      next(new ErrorResponse(uploadErr.message || 'Could not read the photo', 400));
      return;
    }
    asyncHandler(async (request, response, done) => {
      try {
        if (!isMettalaHospital(request.organization, request.organization?.name)) {
          throw new ErrorResponse('Invoice photo import is available for Mettala Medical Center', 403);
        }
        const files = Array.isArray(request.files) ? request.files : [];
        if (!files.length) {
          throw new ErrorResponse('Choose an invoice photo', 400);
        }
        const importDir = path.join(__dirname, '..', 'uploads', 'purchase-invoices');
        fs.mkdirSync(importDir, { recursive: true });
        const tables = [];
        const documentIds = [];
        let readError = '';
        let rotation = 0;
        for (const file of files) {
          const id = crypto.randomUUID();
          const ext = /\.pdf$/i.test(file.originalname || '') || file.mimetype === 'application/pdf' ? '.pdf' : '.jpg';
          fs.writeFileSync(path.join(importDir, `${id}${ext}`), file.buffer);
          documentIds.push(id);
          try {
            const read = await readInvoiceImage(file.buffer, file.mimetype);
            if (read.readError) readError = read.readError;
            if (read.rotation) rotation = read.rotation;
            if (read.table) tables.push(read.table);
          } catch (err) {
            console.error('[invoice-import]', err.message);
            readError = err.message || 'Could not read the invoice';
          }
        }
        const parsedFallback = tables.some((table) => table.items?.length)
          ? null
          : parsePurchaseInvoiceText('', []);
        const sourceItems = tables.flatMap((table) => table.items || []);
        const itemsSource = sourceItems.length ? sourceItems : (parsedFallback?.items || []);
        const primary = tables.find((table) => table.headerScore >= 4) || tables[0] || {};
        const catalog = await Medicine.find({ isActive: { $ne: false } })
          .select('name genericName sellingPrice mrp gstPercent unitsPerStrip')
          .limit(8000)
          .lean();
        const items = itemsSource.map((item) => {
          const ranked = rankMedicines(item.medicineName, catalog);
          const exact = ranked[0] && ranked[0].score >= 0.92 ? ranked[0] : null;
          return {
            ...item,
            medicineId: exact ? String(exact.medicine._id) : '',
            matchedName: exact ? exact.medicine.name : '',
            sellingPrice: exact?.medicine?.sellingPrice ?? '',
            packSize: exact?.medicine?.unitsPerStrip || '',
            suggestions: ranked.map((row) => ({
              id: String(row.medicine._id),
              name: row.medicine.name,
              score: Math.round(row.score * 100),
            })),
          };
        });
        response.status(200).json({
          success: true,
          data: {
            supplierName: primary.supplierName || '',
            gstNumber: primary.gstNumber || '',
            invoiceNumber: primary.invoiceNumber || '',
            purchaseDate: primary.purchaseDate || '',
            subtotal: primary.subtotal || '',
            cgst: primary.cgst || '',
            sgst: primary.sgst || '',
            igst: primary.igst || '',
            netAmount: primary.netAmount || '',
            calculatedAmount: primary.calculatedAmount || items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0),
            totalsMismatch: Boolean(primary.totalsMismatch),
            rotation,
            documentId: documentIds[0] || '',
            items,
            readError,
          },
        });
      } catch (err) {
        done(err.statusCode ? err : new ErrorResponse(err.message || 'Could not import the invoice', 500));
      }
    })(req, res, next);
  });
};
exports.listPurchases = run((req) => purchaseService.listPurchases(req.query));
exports.getPurchase = run((req) => purchaseService.getPurchase(req.params.id));
exports.updatePurchase = run((req) => purchaseService.updatePurchaseHeader(req));
exports.cancelPurchase = run((req) => purchaseService.cancelPurchase(req));
exports.previewReturn = run((req) => purchaseService.previewReturn(req));
exports.createReturn = run((req) => purchaseService.createReturn(req), 201);
exports.listReturns = run((req) => purchaseService.listReturns(req.query));
exports.getReturn = run((req) => purchaseService.getReturn(req.params.id));
exports.cancelReturn = run((req) => purchaseService.cancelReturn(req));
exports.getLedger = run((req) => purchaseService.getLedger(req.query));
exports.getValuation = run((req) => purchaseService.getValuation(req.query));
exports.getReports = run((req) => purchaseService.getReports(req.query));
exports.getDashboardCards = run(() => purchaseService.getDashboardCards());

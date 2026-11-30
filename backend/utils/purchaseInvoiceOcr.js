const fs = require('fs');
const path = require('path');
const { wordsFromTsv, extractInvoiceTable } = require('./purchaseInvoiceTable');

const cachePath = path.join(__dirname, '..', 'tessdata');
let workerPromise = null;

const getWorker = () => {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, PSM } = require('tesseract.js');
      fs.mkdirSync(cachePath, { recursive: true });
      const worker = await createWorker('eng', 1, { cachePath });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
        preserve_interword_spaces: '0',
        user_defined_dpi: '300',
      });
      return worker;
    })().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
};

const prepareImage = async (buffer, degrees) => {
  const sharp = require('sharp');
  let image = sharp(buffer, { failOn: 'none' }).rotate();
  if (degrees) image = image.rotate(degrees);
  return image
    .resize({ width: 3000, height: 3000, fit: 'inside', withoutEnlargement: false })
    .grayscale()
    .normalize()
    .sharpen()
    .png()
    .toBuffer();
};

const recognizeWords = async (image) => {
  const worker = await getWorker();
  const result = await worker.recognize(image, {}, { text: true, tsv: true });
  const text = String(result?.data?.text || '');
  const words = wordsFromTsv(result?.data?.tsv);
  return { text, words, table: extractInvoiceTable(words) };
};

const scoreTable = (table) => (table?.headerScore || 0) * 10 + (table?.items?.length || 0) * 5;

const wordsFromPdf = async (buffer) => {
  const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), disableWorker: true }).promise;
  const words = [];
  const pages = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const pageWords = [];
    content.items.forEach((item) => {
      const text = String(item.str || '').replace(/\s+/g, ' ').trim();
      if (!text) return;
      const height = item.height || Math.abs(item.transform?.[3]) || 10;
      const word = {
        text,
        left: item.transform?.[4] || 0,
        top: viewport.height - (item.transform?.[5] || 0) - height,
        width: item.width || Math.max(8, text.length * 4),
        height,
        confidence: 96,
      };
      words.push(word);
      pageWords.push(word);
    });
    pages.push(pageWords);
  }
  return { words, pages, pageCount: doc.numPages };
};

const readInvoiceImage = async (buffer, mime = '') => {
  if (!buffer || !buffer.length) {
    const error = new Error('The invoice file is empty');
    error.statusCode = 400;
    throw error;
  }
  const isPdf = mime === 'application/pdf' || (buffer.slice(0, 5).toString() === '%PDF-');
  if (isPdf) {
    try {
      const pdf = await wordsFromPdf(buffer);
      if (!pdf.words.length) {
        return {
          text: '',
          lines: [],
          table: extractInvoiceTable([]),
          rotation: 0,
          pageCount: pdf.pageCount,
          readError: 'This PDF has no text layer. Photograph the page or upload a PDF exported from the billing software.',
        };
      }
      const tables = (pdf.pages.length ? pdf.pages : [pdf.words]).map((pageWords) => extractInvoiceTable(pageWords));
      const items = tables.flatMap((table) => table.items);
      const primary = tables.find((table) => table.headerScore >= 4) || tables[0] || extractInvoiceTable([]);
      return {
        text: pdf.words.map((word) => word.text).join('\n'),
        lines: [],
        table: { ...primary, items },
        rotation: 0,
        pageCount: pdf.pageCount,
      };
    } catch (err) {
      console.error('[invoice-import] PDF read failed', err.message);
      return {
        text: '',
        lines: [],
        table: extractInvoiceTable([]),
        rotation: 0,
        pageCount: 0,
        readError: 'Could not read this PDF. Upload a clear photo of the invoice.',
      };
    }
  }

  try {
    const sharp = require('sharp');
    const meta = await sharp(buffer, { failOn: 'none' }).rotate().metadata();
    const portrait = (meta.height || 0) > (meta.width || 0) * 1.05;
    const rotations = portrait ? [90, 270, 0, 180] : [0, 90, 270, 180];
    let best = null;
    for (const rotation of rotations) {
      const image = await prepareImage(buffer, rotation);
      const recognized = await recognizeWords(image);
      const score = scoreTable(recognized.table);
      console.error(`[invoice-import] rotation ${rotation} header ${recognized.table.headerScore} rows ${recognized.table.items.length}`);
      if (!best || score > best.score) best = { ...recognized, rotation, score };
      if ((recognized.table.headerScore || 0) >= 5 && recognized.table.items.length >= 2) break;
    }
    return {
      text: best?.text || '',
      lines: [],
      table: best?.table || extractInvoiceTable([]),
      rotation: best?.rotation || 0,
      pageCount: 1,
    };
  } catch (err) {
    if (err && err.code === 'MODULE_NOT_FOUND') {
      const error = new Error('Invoice photo reading is not installed on this server yet');
      error.statusCode = 503;
      throw error;
    }
    console.error('[invoice-import] OCR failed', err.message);
    const error = new Error(err.message || 'Could not read the invoice photo');
    error.statusCode = err.statusCode || 500;
    throw error;
  }
};

module.exports = { readInvoiceImage, prepareImage };

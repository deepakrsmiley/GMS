import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Loader2, Plus, Trash2, Upload } from 'lucide-react';
import api from '../../services/api';

const todayInput = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const blankRow = () => ({
  key: newKey(),
  medicineId: '',
  medicineName: '',
  matchedName: '',
  sellingPrice: '',
  packSize: '',
  batchNumber: '',
  expiry: '',
  quantity: '',
  freeQuantity: '',
  purchaseRate: '',
  mrp: '',
  gstPercent: '',
  search: '',
  results: [],
  open: false,
});

const fromParsed = (item) => ({
  ...blankRow(),
  medicineId: item.medicineId || '',
  medicineName: item.matchedName || item.medicineName || '',
  matchedName: item.matchedName || '',
  printedName: item.medicineName || '',
  sellingPrice: item.sellingPrice ?? '',
  packSize: item.packSize || '',
  batchNumber: item.batchNumber || '',
  expiry: item.expiry || '',
  quantity: item.quantity ?? '',
  freeQuantity: item.freeQuantity ?? '',
  purchaseRate: item.purchaseRate ?? '',
  mrp: item.mrp ?? '',
  gstPercent: item.gstPercent ?? '',
  amount: item.amount ?? '',
  confidence: item.confidence ?? '',
  uncertain: Boolean(item.uncertain || item.amountMismatch),
  suggestions: item.suggestions || [],
  search: item.matchedName || item.medicineName || '',
});

const pickSupplier = (printed, suppliers) => {
  const text = String(printed || '').toLowerCase();
  if (!text) return '';
  const hit = suppliers.find((supplier) => {
    const name = String(supplier.name || '').toLowerCase();
    return name && (text.includes(name) || name.includes(text));
  });
  return hit?._id || '';
};

export default function PurchaseInvoiceImport({
  suppliers,
  gstMode,
  paymentType,
  paymentStatus,
  onLoaded,
}) {
  const cameraRef = useRef(null);
  const fileRef = useRef(null);
  const photoUrlsRef = useRef([]);
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [photoUrls, setPhotoUrls] = useState([]);
  const [supplier, setSupplier] = useState('');
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayInput());
  const [rows, setRows] = useState([]);
  const [rotation, setRotation] = useState(0);
  const [netAmount, setNetAmount] = useState('');
  const [calculatedAmount, setCalculatedAmount] = useState(0);
  const [totalsMismatch, setTotalsMismatch] = useState(false);
  const [documentId, setDocumentId] = useState('');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => () => {
    photoUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const readyCount = useMemo(
    () => rows.filter((row) => row.medicineId && row.batchNumber && row.expiry && Number(row.quantity) > 0 && row.purchaseRate !== '').length,
    [rows],
  );

  const setRow = (key, patch) => {
    setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const searchMedicine = async (key, value) => {
    setRow(key, { search: value, open: true, medicineId: '', medicineName: '' });
    if (value.trim().length < 2) {
      setRow(key, { results: [] });
      return;
    }
    const res = await api.get('/pharmacy/search', { params: { q: value.trim(), catalog: 1 } });
    setRow(key, { results: res.data.data || [], open: true });
  };

  const pickMedicine = (key, medicine) => {
    setRow(key, {
      medicineId: medicine._id,
      medicineName: medicine.name,
      matchedName: medicine.name,
      sellingPrice: medicine.sellingPrice ?? '',
      packSize: medicine.unitsPerStrip || '',
      gstPercent: medicine.gstPercent ?? '',
      search: medicine.name,
      open: false,
      results: [],
    });
  };

  const readPhotos = async (fileList, append = false) => {
    const files = [...(fileList || [])].filter(Boolean);
    if (!files.length) return;
    setError('');
    setNote('');
    setReading(true);
    setOpen(true);
    const urls = files.map((file) => URL.createObjectURL(file));
    setPhotoUrls((current) => {
      if (!append) current.forEach((url) => URL.revokeObjectURL(url));
      const next = append ? [...current, ...urls] : urls;
      photoUrlsRef.current = next;
      return next;
    });
    try {
      const form = new FormData();
      files.forEach((file) => form.append('invoice', file));
      const res = await api.post('/pharmacy/purchases/import-preview', form, {
        timeout: 180000,
        transformRequest: [(data, headers) => {
          if (headers && typeof headers.delete === 'function') headers.delete('Content-Type');
          else if (headers) delete headers['Content-Type'];
          return data;
        }],
      });
      const data = res.data.data || {};
      const nextRows = (data.items || []).map(fromParsed);
      setSupplier((current) => (append && current ? current : (pickSupplier(data.supplierName, suppliers) || current)));
      setSupplierInvoiceNumber((current) => (append && current ? current : (data.invoiceNumber || current)));
      setPurchaseDate((current) => (append && current ? current : (data.purchaseDate || current || todayInput())));
      setRotation(data.rotation || 0);
      setNetAmount(data.netAmount ?? '');
      setCalculatedAmount(Number(data.calculatedAmount) || 0);
      setTotalsMismatch(Boolean(data.totalsMismatch));
      setDocumentId(data.documentId || '');
      setConfirming(false);
      setRows((current) => {
        const merged = append ? [...current.filter((row) => row.medicineId || row.search || row.quantity), ...nextRows] : nextRows;
        return merged.length ? merged : [blankRow()];
      });
      if (data.readError) {
        setNote(`${data.readError}. The photo stays open so you can type each medicine, then press Load stock.`);
      } else if (!nextRows.length) {
        setNote('The photo is open, but no medicine line could be read. Type the lines, correct them, then press Load stock.');
      } else {
        setNote('Everything read from the invoice is in this preview. Correct the red fields, then press Load stock. Stock is added only after Load.');
      }
    } catch (err) {
      if (!append) setRows([blankRow()]);
      setError(err.response?.data?.message || 'Could not read this invoice photo.');
    } finally {
      setReading(false);
    }
  };

  const loadStock = async (commit) => {
    setError('');
    if (!supplier || !supplierInvoiceNumber.trim()) {
      setError('Select the supplier and enter the invoice number.');
      return;
    }
    const items = rows.filter((row) => row.medicineId || row.search || row.quantity);
    if (!items.length) {
      setError('Add at least one medicine line.');
      return;
    }
    const missing = items.find((row) => !row.medicineId || !row.batchNumber || !row.expiry || !(Number(row.quantity) > 0) || row.purchaseRate === '');
    if (missing) {
      setConfirming(false);
      setError(`Choose the medicine from the list and fill batch, expiry, quantity, and rate for ${missing.search || missing.printedName || 'each line'}.`);
      return;
    }
    if (!commit) {
      setConfirming(true);
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/pharmacy/purchases', {
        supplier,
        supplierInvoiceNumber: supplierInvoiceNumber.trim(),
        purchaseDate,
        paymentType,
        paymentStatus,
        gstMode,
        overallDiscount: 0,
        notes: 'Loaded after invoice review',
        sourceDocument: documentId,
        items: items.map((row) => ({
          medicineId: row.medicineId,
          medicineName: row.medicineName,
          batchNumber: row.batchNumber.trim(),
          quantityUnit: 'pcs',
          packSize: 1,
          quantity: Number(row.quantity),
          purchaseRate: Number(row.purchaseRate),
          discount: 0,
          gstPercent: Number(row.gstPercent) || 0,
          expiryDate: row.expiry,
          freeQuantity: Number(row.freeQuantity) || 0,
          mrp: row.mrp === '' || row.mrp == null ? undefined : Number(row.mrp),
        })),
        returns: [],
      });
      setOpen(false);
      onLoaded?.(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load this stock.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="pur-import-actions">
        <button type="button" className="btn-primary" onClick={() => cameraRef.current?.click()}>
          <Camera size={16} /> Take invoice photo
        </button>
        <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()}>
          <Upload size={16} /> Import invoice
        </button>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            readPhotos(file ? [file] : [], false);
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files || [])];
            e.target.value = '';
            readPhotos(files, open);
          }}
        />
      </div>

      {open && (
        <div className="pur-import" role="dialog" aria-modal="true" aria-label="Invoice preview">
          <div className="pur-import__panel">
            <header className="pur-import__head">
              <div>
                <h2>Invoice preview</h2>
                <p>The photo is filled in line by line. Correct any red field, then press Load stock.</p>
              </div>
              <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Close</button>
            </header>

            <div className="pur-import__body">
              {photoUrls.length > 0 && (
                <div className="pur-import__photos">
                  {photoUrls.map((url) => (
                    <img key={url} src={url} alt="Purchase invoice" className="pur-import__photo" style={rotation ? { transform: `rotate(${rotation}deg)` } : undefined} />
                  ))}
                </div>
              )}
              {reading && (
                <p className="pur-import__note"><Loader2 size={16} className="animate-spin" /> Reading the invoice…</p>
              )}
              {(netAmount !== '' || calculatedAmount > 0) && (
                <p className="pur-import__note">
                  Row amount total {calculatedAmount}. {netAmount !== '' ? `Invoice net ${netAmount}.` : ''}
                  {totalsMismatch ? ' These totals do not match. Correct the rows before loading stock.' : ''}
                </p>
              )}
              {note && <p className="pur-import__note">{note}</p>}
              {error && <p className="pur-error">{error}</p>}

              <div className="pur-grid">
                <label className="pur-field pur-field--wide">
                  <span>Supplier</span>
                  <select className={`input-field text-sm${!supplier ? ' pur-input--bad' : ''}`} value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                    <option value="">Select supplier</option>
                    {suppliers.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
                  </select>
                </label>
                <label className="pur-field">
                  <span>Invoice number</span>
                  <input className={`input-field text-sm${!supplierInvoiceNumber.trim() ? ' pur-input--bad' : ''}`} value={supplierInvoiceNumber} onChange={(e) => setSupplierInvoiceNumber(e.target.value)} />
                </label>
                <label className="pur-field">
                  <span>Purchase date</span>
                  <input type="date" className="input-field text-sm" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
                </label>
              </div>

              <div className="pur-import__lines">
                {rows.map((row, index) => {
                  const medicineBad = !row.medicineId;
                  const batchBad = !String(row.batchNumber || '').trim();
                  const expiryBad = !row.expiry;
                  const qtyBad = !(Number(row.quantity) > 0);
                  const rateBad = row.purchaseRate === '' || row.purchaseRate == null;
                  const fieldClass = (bad) => `input-field text-sm${bad ? ' pur-input--bad' : ''}`;
                  return (
                  <article key={row.key} className={`pur-line${medicineBad || batchBad || expiryBad || qtyBad || rateBad ? ' pur-line--fix' : ''}`}>
                    <div className="pur-line__top">
                      <span className="pur-line__num">{index + 1}</span>
                      <div className="pur-line__search">
                        <label className="pur-field">
                          <span>Medicine {row.printedName && !row.medicineId ? `(read as ${row.printedName})` : ''}</span>
                          <input
                            className={fieldClass(medicineBad)}
                            value={row.search}
                            onChange={(e) => searchMedicine(row.key, e.target.value)}
                            placeholder="Search the medicine list"
                          />
                        </label>
                        {!row.medicineId && row.suggestions?.length > 0 && !row.open && (
                          <div className="pur-suggest">
                            {row.suggestions.map((item) => (
                              <button key={item.id} type="button" onClick={() => pickMedicine(row.key, { _id: item.id, name: item.name })}>
                                <strong>{item.name}</strong>
                              </button>
                            ))}
                          </div>
                        )}
                        {row.open && row.results?.length > 0 && (
                          <div className="pur-suggest">
                            {row.results.map((medicine) => (
                              <button key={medicine._id} type="button" onClick={() => pickMedicine(row.key, medicine)}>
                                <strong>{medicine.name}</strong>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <button type="button" className="pur-icon-btn" aria-label="Remove line" onClick={() => setRows((list) => list.filter((item) => item.key !== row.key))}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <div className="pur-line__grid">
                      <label className="pur-field"><span>Batch</span><input className={fieldClass(batchBad)} value={row.batchNumber} onChange={(e) => setRow(row.key, { batchNumber: e.target.value })} /></label>
                      <label className="pur-field"><span>Expiry</span><input type="month" className={fieldClass(expiryBad)} value={row.expiry} onChange={(e) => setRow(row.key, { expiry: e.target.value })} /></label>
                      <label className="pur-field"><span>Qty</span><input type="number" min="0" className={fieldClass(qtyBad)} value={row.quantity} onChange={(e) => setRow(row.key, { quantity: e.target.value })} /></label>
                      <label className="pur-field"><span>Free</span><input type="number" min="0" className="input-field text-sm" value={row.freeQuantity} onChange={(e) => setRow(row.key, { freeQuantity: e.target.value })} /></label>
                      <label className="pur-field"><span>Rate</span><input type="number" min="0" className={fieldClass(rateBad)} value={row.purchaseRate} onChange={(e) => setRow(row.key, { purchaseRate: e.target.value })} /></label>
                      <label className="pur-field"><span>MRP</span><input type="number" min="0" className="input-field text-sm" value={row.mrp} onChange={(e) => setRow(row.key, { mrp: e.target.value })} /></label>
                      <label className="pur-field"><span>GST %</span><input type="number" min="0" className="input-field text-sm" value={row.gstPercent} onChange={(e) => setRow(row.key, { gstPercent: e.target.value })} /></label>
                      <label className="pur-field"><span>Amount {row.confidence !== '' && row.confidence != null ? `· read ${row.confidence}%` : ''}</span><input type="number" min="0" className={`input-field text-sm${row.uncertain ? ' pur-input--bad' : ''}`} value={row.amount} onChange={(e) => setRow(row.key, { amount: e.target.value, uncertain: false })} /></label>
                    </div>
                  </article>
                  );
                })}
              </div>
              <button type="button" className="pur-add" onClick={() => setRows((list) => [...list, blankRow()])}>
                <Plus size={16} /> Add line
              </button>
            </div>

            <footer className="pur-import__foot">
              <span>{readyCount} of {rows.length} line{rows.length === 1 ? '' : 's'} ready. Red fields still need a correction.</span>
              <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()}>Add another photo</button>
              {confirming && (
                <span>
                  Load {readyCount} medicines into stock for invoice {supplierInvoiceNumber || '—'}?
                  {totalsMismatch ? ' The invoice total does not match the row amounts. Load only after you have checked them.' : ''}
                </span>
              )}
              {confirming ? (
                <button type="button" className="btn-primary" disabled={loading || reading} onClick={() => loadStock(true)}>
                  {loading ? 'Loading stock…' : 'Confirm load'}
                </button>
              ) : (
                <button type="button" className="btn-primary" disabled={loading || reading} onClick={() => loadStock(false)}>
                  Verify and load stock
                </button>
              )}
            </footer>
          </div>
        </div>
      )}
    </>
  );
}

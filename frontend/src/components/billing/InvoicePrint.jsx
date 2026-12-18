import React from 'react';
import { useSelector } from 'react-redux';
import { Printer, X, Download } from 'lucide-react';
import { useBranding } from '../../hooks/useBranding';

/* Sri Sanjeevi outpatient bill — A5 landscape, matching the hospital bill sheet. */

const HEADERS = ['No.', 'Description', 'Batch No.', 'Exp. Date', 'Qty', 'MRP', 'Rate', 'Disc %', 'Amount'];
const COL_WIDTHS = ['5%', '27%', '15%', '8%', '6%', '9%', '9%', '8%', '13%'];
const FULL_CAP = 12;
const DISCLAIMER = 'PAYMENT IS DUE UPON RECEIPT. ALL DISPUTES ARE SUBJECT TO LOCAL JURISDICTION. MEDICINES ONCE SOLD WILL NOT BE TAKEN BACK.';

const money = (n) => Number(n || 0).toFixed(2);
const ones = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE',
  'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
const tens_ = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];

function conv(n) {
  if (n < 20) return ones[n];
  if (n < 100) return tens_[Math.floor(n / 10)] + (n % 10 ? ` ${ones[n % 10]}` : '');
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
  const day = String(dt.getDate()).padStart(2, '0');
  const mon = String(dt.getMonth() + 1).padStart(2, '0');
  return `${day}-${mon}-${dt.getFullYear()}`;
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

function ContactLine({ label, value }) {
  return (
    <div className="gms-contact-row">
      <span className="gms-contact-lbl">{label}</span>
      <span className="gms-contact-colon">:</span>
      <span className="gms-contact-val">{value || '—'}</span>
    </div>
  );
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
  const pct = Number(item.discountPercent) || 0;
  return gross * (pct / 100);
}

function lastCapacity(totalRowCount) {
  const totalsH = Math.max(1, totalRowCount) * 15;
  return Math.max(1, Math.floor((212 - totalsH) / 17));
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

function MetaLine({ label, value }) {
  return (
    <div className="gms-meta-row">
      <span className="gms-lbl">{label}</span>
      <span className="gms-colon">:</span>
      <span className="gms-val">{value || '—'}</span>
    </div>
  );
}

function BillPage({
  pageItems,
  startIndex,
  pageNo,
  pageCount,
  isLast,
  logo,
  hospitalName,
  hospitalAddress,
  phone,
  gstNumber,
  drugLicenseNumber,
  title,
  patientName,
  doctorName,
  patientAddress,
  billNo,
  billDate,
  dueDate,
  patientType,
  billType,
  totalRows,
  summary,
  disclaimer,
}) {
  const numeric = new Set([4, 5, 6, 7, 8]);
  return (
    <div className="gms-page">
      <header className="gms-head">
        <div className="gms-logo">
          {logo ? <img src={logo} alt="" /> : null}
        </div>
        <div className="gms-head-center">
          <div className="gms-hospital">{String(hospitalName || '').toUpperCase()}</div>
          {hospitalAddress ? <div className="gms-address">{hospitalAddress}</div> : null}
          <div className="gms-title">{title}</div>
        </div>
        <div className="gms-contact">
          <ContactLine label="DL No." value={drugLicenseNumber} />
          <ContactLine label="GSTIN" value={gstNumber} />
          <ContactLine label="Phone" value={phone} />
        </div>
      </header>

      <section className="gms-meta">
        <div className="gms-meta-col">
          <MetaLine label="Patient Name" value={patientName} />
          <MetaLine label="Doctor Name" value={doctorName} />
          <MetaLine label="Address" value={patientAddress} />
        </div>
        <div className="gms-meta-col">
          <MetaLine label="Bill No." value={billNo} />
          <MetaLine label="Bill Date" value={billDate} />
          <MetaLine label="Due Date" value={dueDate} />
          <MetaLine label="Patient Type" value={patientType} />
          <MetaLine label="Bill Type" value={billType} />
        </div>
      </section>

      <table className="gms-table">
        <colgroup>
          {COL_WIDTHS.map((width, index) => <col key={index} style={{ width }} />)}
        </colgroup>
        <thead>
          <tr>
            {HEADERS.map((label) => <th key={label}>{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {pageItems.map((item, i) => {
            const cells = [
              String(startIndex + i + 1),
              item.description,
              item.batch,
              item.expiry,
              item.qty,
              item.mrp,
              item.rate,
              item.disc,
              item.amount,
            ];
            return (
              <tr key={`${startIndex}-${i}`}>
                {cells.map((value, c) => (
                  <td key={c} className={c === 0 || c === 1 ? 'left' : (numeric.has(c) ? 'num' : 'mid')}>
                    <span>{value}</span>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="gms-after">
        {isLast ? (
          <table className="gms-totals">
            <tbody>
              {totalRows.map((row) => (
                <tr key={row.label}>
                  <td className={row.strong ? 'strong' : ''}>{row.label}</td>
                  <td className="num strong">{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="gms-continued">Continued on next page</div>
        )}
      </div>

      <div className="gms-sign">
        {isLast ? (
          <>
            <div>No. Of Items : {summary.count}</div>
            <div>Prepared By : {summary.preparedBy}</div>
            <div className="gms-words">Amount in Words : {summary.words}</div>
            <div>Authorised Signatory :</div>
          </>
        ) : <div />}
      </div>

      <footer className="gms-foot">
        <span>{disclaimer || DISCLAIMER}</span>
        <span>Page {pageNo} of {pageCount}</span>
      </footer>
    </div>
  );
}

export default function InvoicePrint({ bill, onClose, onDownloadPdf, onDownloadPdfA5, onDownloadThermal }) {
  const { branding } = useBranding();
  const organization = useSelector((s) => s.auth?.user?.organization);
  const hospitalName = (branding.hospitalName && branding.hospitalName !== 'Your Hospital Name')
    ? branding.hospitalName
    : (organization?.name || branding.hospitalName || 'Hospital');

  if (!bill) return null;

  const [title, typeLabel] = billHeading(bill);
  const when = bill.createdAt || bill.billDate || new Date();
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

  let running = 0;
  const sheets = pages.map((pageItems) => {
    const startIndex = running;
    running += pageItems.length;
    return { pageItems, startIndex };
  });

  const primary = branding.primaryColor || '#0f172a';
  const patientLabel = bill.patient?.name || 'Walk-in';
  const statusLabel = String(bill.status || 'pending').replace(/^./, (c) => c.toUpperCase());
  const dueNow = Number(bill.dueAmount) || 0;

  return (
    <>
      <div className="gms-preview-chrome">
        <div className="gms-preview-id">
          <div>
            <div className="gms-preview-kicker">{title}</div>
            <div className="gms-preview-billno">{bill.billNumber || 'Bill preview'}</div>
            <div className="gms-preview-sub">{patientLabel} · {sheets.length} page{sheets.length === 1 ? '' : 's'} · A5 landscape</div>
          </div>
          <span className={`gms-preview-pill gms-preview-pill--${bill.status || 'pending'}`}>{statusLabel}</span>
          <div className="gms-preview-money">
            <span>Net ₹{money(net)}</span>
            <span>{dueNow > 0 ? `Due ₹${money(dueNow)}` : 'Settled'}</span>
          </div>
        </div>
        <div className="gms-preview-actions">
          <button type="button" onClick={() => window.print()} className="gms-preview-print">
            <Printer size={16} /> Print
          </button>
          {onDownloadPdf && (
            <button type="button" onClick={() => onDownloadPdf(bill._id)} className="gms-preview-ghost">
              <Download size={15} /> PDF A4
            </button>
          )}
          {onDownloadPdfA5 && (
            <button type="button" onClick={() => onDownloadPdfA5(bill._id)} className="gms-preview-ghost">
              <Download size={15} /> PDF A5
            </button>
          )}
          {onDownloadThermal && (
            <button type="button" onClick={() => onDownloadThermal(bill._id)} className="gms-preview-ghost">
              Thermal
            </button>
          )}
          <button type="button" onClick={onClose} className="gms-preview-close" aria-label="Close preview">
            <X size={16} />
          </button>
        </div>
      </div>

      <div id="gms-bill-backdrop">
        <div id="gms-bill-root">
          {sheets.map((sheet, index) => (
            <BillPage
              key={sheet.startIndex}
              pageItems={sheet.pageItems}
              startIndex={sheet.startIndex}
              pageNo={index + 1}
              pageCount={sheets.length}
              isLast={index === sheets.length - 1}
              logo={branding.logo || organization?.logo || ''}
              hospitalName={hospitalName}
              hospitalAddress={branding.address || ''}
              phone={branding.phone || ''}
              gstNumber={branding.gstNumber || ''}
              drugLicenseNumber={branding.drugLicenseNumber || ''}
              title={title}
              patientName={(bill.patient?.name || 'WALK-IN CUSTOMER').toUpperCase()}
              doctorName={bill.doctor?.name || '—'}
              patientAddress={formatAddress(bill.patient?.address)}
              billNo={bill.billNumber || '—'}
              billDate={fmtDateTime(when)}
              dueDate={fmtDate(when)}
              patientType={patientTypeLabel(bill, net)}
              billType={typeLabel}
              totalRows={totalRows}
              disclaimer={(branding.invoiceTerms || '').trim() || DISCLAIMER}
              summary={{
                count: items.length,
                preparedBy,
                words: rupeesInWords(net),
              }}
            />
          ))}
        </div>
      </div>

      <style>{`
        .gms-preview-chrome {
          position: fixed;
          top: 12px;
          left: 16px;
          right: 16px;
          z-index: 10001;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
          padding: 12px 14px;
          background: rgba(255, 255, 255, 0.94);
          border: 1px solid rgba(15, 23, 42, 0.08);
          border-radius: 16px;
          box-shadow: 0 10px 40px rgba(15, 23, 42, 0.12);
          backdrop-filter: blur(10px);
          font-family: Arial, Helvetica, sans-serif;
        }
        .gms-preview-id { display: flex; align-items: center; gap: 14px; min-width: 0; }
        .gms-preview-kicker { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #64748b; }
        .gms-preview-billno { font-size: 16px; font-weight: 700; color: #0f172a; }
        .gms-preview-sub { font-size: 12px; color: #64748b; }
        .gms-preview-pill {
          font-size: 11px;
          font-weight: 700;
          padding: 4px 8px;
          border-radius: 999px;
          background: #e2e8f0;
          color: #334155;
        }
        .gms-preview-pill--paid { background: #dcfce7; color: #166534; }
        .gms-preview-pill--partial { background: #fef3c7; color: #92400e; }
        .gms-preview-pill--pending, .gms-preview-pill--draft { background: #fee2e2; color: #991b1b; }
        .gms-preview-money { display: flex; flex-direction: column; font-size: 12px; font-weight: 700; color: #0f172a; }
        .gms-preview-money span:last-child { font-weight: 500; color: #64748b; }
        .gms-preview-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
        .gms-preview-print, .gms-preview-ghost, .gms-preview-close {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          padding: 8px 12px;
        }
        .gms-preview-print { background: ${primary}; color: #fff; border: none; }
        .gms-preview-ghost { background: #fff; color: #0f172a; border: 1px solid #cbd5e1; }
        .gms-preview-close { background: #f1f5f9; color: #334155; border: none; padding: 8px; }
        #gms-bill-backdrop {
          position: fixed;
          inset: 0;
          z-index: 10000;
          overflow: auto;
          padding: 108px 16px 40px;
          display: flex;
          flex-direction: column;
          align-items: center;
          background:
            radial-gradient(circle at top, rgba(255,255,255,0.9), rgba(226,232,240,0.2) 28%),
            linear-gradient(180deg, #eef2f7 0%, #dbe3ee 100%);
        }
        #gms-bill-root .gms-page {
          width: 734px;
          min-height: 499px;
          box-sizing: border-box;
          background: #fff;
          color: #000;
          font-family: Arial, Helvetica, sans-serif;
          border: 1px solid #000;
          padding: 6px 8px 5px;
          display: flex;
          flex-direction: column;
          box-shadow: 0 22px 50px rgba(15, 23, 42, 0.16);
        }
        #gms-bill-root .gms-page + .gms-page { margin-top: 16px; }
        #gms-bill-root .gms-head {
          display: grid;
          grid-template-columns: 1fr 1.6fr 1fr;
          align-items: start;
          column-gap: 12px;
          min-height: 76px;
          padding: 2px 0 8px;
          border-bottom: 1px solid #000;
        }
        #gms-bill-root .gms-logo {
          width: 100%;
          min-height: 60px;
          display: flex;
          align-items: flex-start;
          justify-content: flex-start;
        }
        #gms-bill-root .gms-logo img {
          width: 58px;
          height: 58px;
          object-fit: contain;
          display: block;
        }
        #gms-bill-root .gms-head-center {
          width: 100%;
          text-align: center;
          padding-top: 2px;
        }
        #gms-bill-root .gms-hospital {
          font-size: 20px;
          font-weight: 800;
          line-height: 1.1;
          letter-spacing: 0.3px;
        }
        #gms-bill-root .gms-address {
          font-size: 10px;
          line-height: 1.3;
          margin-top: 2px;
        }
        #gms-bill-root .gms-title {
          font-size: 12.5px;
          font-weight: 800;
          letter-spacing: 0.4px;
          margin-top: 4px;
        }
        #gms-bill-root .gms-contact {
          width: 100%;
          font-size: 11px;
          line-height: 1.45;
          padding-top: 2px;
        }
        #gms-bill-root .gms-contact-row {
          display: grid;
          grid-template-columns: 52px 10px minmax(0, 1fr);
          align-items: start;
        }
        #gms-bill-root .gms-contact-lbl,
        #gms-bill-root .gms-contact-colon {
          font-weight: 700;
        }
        #gms-bill-root .gms-contact-colon { text-align: center; }
        #gms-bill-root .gms-contact-val {
          text-align: left;
          word-break: break-word;
          overflow-wrap: anywhere;
        }
        #gms-bill-root .gms-meta {
          position: relative;
          display: grid;
          grid-template-columns: 1fr 1fr;
          border-bottom: 1px solid #000;
          margin: 0 0 5px;
          padding: 4px 0;
        }
        #gms-bill-root .gms-meta::before {
          content: '';
          position: absolute;
          left: 50%;
          top: 0;
          bottom: 0;
          width: 0;
          border-left: 1px solid #000;
        }
        #gms-bill-root .gms-meta-col { min-width: 0; padding: 0 8px 0 2px; }
        #gms-bill-root .gms-meta-col + .gms-meta-col { padding: 0 2px 0 10px; }
        #gms-bill-root .gms-meta-row {
          display: grid;
          grid-template-columns: 102px 12px minmax(0, 1fr);
          align-items: center;
          min-height: 17px;
          font-size: 11.5px;
          line-height: 17px;
        }
        #gms-bill-root .gms-lbl,
        #gms-bill-root .gms-colon { font-weight: 700; }
        #gms-bill-root .gms-colon { text-align: center; }
        #gms-bill-root .gms-val {
          min-width: 0;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
        #gms-bill-root .gms-table {
          width: 100%;
          box-sizing: border-box;
          border-collapse: separate;
          border-spacing: 0;
          table-layout: fixed;
          font-size: 11px;
          border-left: 1px solid #111;
          border-top: 1px solid #111;
        }
        #gms-bill-root .gms-table th,
        #gms-bill-root .gms-table td {
          border: none;
          border-right: 1px solid #111;
          border-bottom: 1px solid #111;
          padding: 3px 4px;
          vertical-align: middle;
          line-height: 1.2;
        }
        #gms-bill-root .gms-table td span {
          display: block;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
        #gms-bill-root .gms-table th {
          font-weight: 700;
          text-align: center;
          white-space: normal;
          height: 26px;
          line-height: 1.15;
          background: #f0f0f0;
        }
        #gms-bill-root .gms-table td.left { text-align: left; padding-left: 6px; }
        #gms-bill-root .gms-table td.mid { text-align: center; }
        #gms-bill-root .gms-table td.num { text-align: right; padding-right: 6px; font-variant-numeric: tabular-nums; }
        #gms-bill-root .gms-after {
          display: flex;
          justify-content: flex-end;
          margin-top: 8px;
        }
        #gms-bill-root .gms-continued { margin-right: auto; font-size: 11.5px; padding: 4px 0; }
        #gms-bill-root .gms-totals {
          width: 29%;
          border-collapse: collapse;
          font-size: 12px;
        }
        #gms-bill-root .gms-totals td {
          border: 1px solid #111;
          padding: 3px 8px;
        }
        #gms-bill-root .gms-totals td.num { text-align: right; font-weight: 700; width: 90px; }
        #gms-bill-root .gms-totals td.strong { font-weight: 700; }
        #gms-bill-root .gms-sign {
          margin-top: auto;
          display: grid;
          grid-template-columns: 1fr 29%;
          gap: 3px 8px;
          align-items: baseline;
          font-size: 11.5px;
          padding-top: 8px;
        }
        #gms-bill-root .gms-words { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
        #gms-bill-root .gms-foot {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          margin-top: 6px;
          padding-top: 4px;
          border-top: 1px solid #111;
          font-size: 9px;
          font-weight: 700;
        }
        #gms-bill-root .gms-foot span:first-child {
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
        #gms-bill-root .gms-foot span:last-child { flex: none; }
        @media print {
          .gms-preview-chrome { display: none !important; }
          #gms-bill-root .gms-page { box-shadow: none !important; }
          @page { size: A5 landscape; margin: 4mm; }
          html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
          body * { visibility: hidden !important; }
          #gms-bill-backdrop,
          #gms-bill-backdrop * {
            visibility: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #gms-bill-backdrop {
            position: static !important;
            inset: auto !important;
            overflow: visible !important;
            height: auto !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            background: none !important;
          }
          #gms-bill-root {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
          }
          #gms-bill-root .gms-page {
            width: 100% !important;
            max-width: 100% !important;
            min-height: 136mm;
            height: auto !important;
            margin: 0 !important;
            overflow: visible !important;
            page-break-after: always;
            break-after: page;
          }
          #gms-bill-root .gms-page:last-child {
            page-break-after: auto;
            break-after: auto;
          }
          #gms-bill-root .gms-meta {
            border-bottom: 1px solid #111 !important;
          }
          #gms-bill-root .gms-meta::before {
            content: '' !important;
            border-left: 1px solid #111 !important;
          }
          #gms-bill-root .gms-table {
            border-collapse: separate !important;
            border-spacing: 0 !important;
            border-left: 1px solid #111 !important;
            border-top: 1px solid #111 !important;
          }
          #gms-bill-root .gms-table th,
          #gms-bill-root .gms-table td {
            border: none !important;
            border-right: 1px solid #111 !important;
            border-bottom: 1px solid #111 !important;
          }
          #gms-bill-root .gms-table th {
            background: #f0f0f0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #gms-bill-root .gms-totals {
            border-collapse: collapse !important;
          }
          #gms-bill-root .gms-totals td {
            border: 1px solid #111 !important;
          }
          #gms-bill-root .gms-logo img {
            width: 60px !important;
            height: 60px !important;
            display: block !important;
          }
        }
      `}</style>
    </>
  );
}

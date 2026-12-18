import React, { useEffect } from 'react';
import api from '../../services/api';

export const PAYMENT_MODE_OPTIONS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'GPay / UPI' },
  { value: 'card', label: 'Card' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'online', label: 'Online' },
  { value: 'insurance', label: 'Insurance' },
];

export const emptySplitParts = () => [
  { mode: 'upi', amount: '' },
  { mode: 'cash', amount: '' },
];

export const splitPartsTotal = (parts) =>
  Number((parts || []).reduce((sum, row) => sum + (Number(row.amount) || 0), 0).toFixed(2));

export const splitPartsPayload = (parts) =>
  (parts || [])
    .map((row) => ({ mode: row.mode, amount: Number(row.amount) || 0 }))
    .filter((row) => row.amount > 0);

const money = (n) =>
  `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Single mode, or split across modes (example: bill ₹2000 = GPay ₹1800 + cash ₹200).
 */
export default function SplitPaymentBox({
  split,
  onSplitChange,
  mode,
  onModeChange,
  parts,
  onPartsChange,
  paidAmount,
  onPaidAmountChange,
  billTotal = 0,
  hideToggle = false,
}) {
  const entered = split ? splitPartsTotal(parts) : Number(paidAmount) || 0;
  const remaining = Math.max(Number(billTotal) - entered, 0);

  const updatePart = (index, patch) => {
    onPartsChange(parts.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const fillFull = () => {
    if (!split) {
      onPaidAmountChange(Number(billTotal) || 0);
      return;
    }
    const next = parts.map((row, i) => ({
      ...row,
      amount: i === 0 ? (Number(billTotal) || 0) : '',
    }));
    onPartsChange(next.length ? next : emptySplitParts());
  };

  return (
    <div className="space-y-3">
      {!hideToggle && (
        <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={split}
            onChange={(e) => onSplitChange(e.target.checked)}
          />
          <span>
            Split payment
            <span className="block text-xs text-gray-500">Example: ₹1800 GPay and ₹200 cash on the same bill</span>
          </span>
        </label>
      )}

      {split ? (
        <div className="space-y-2">
          {parts.map((row, index) => (
            <div key={index} className="grid grid-cols-[1fr_120px_28px] gap-2 items-center">
              <select
                className="h-10 px-2 border border-slate-200 rounded-md bg-white text-sm"
                value={row.mode}
                onChange={(e) => updatePart(index, { mode: e.target.value })}
              >
                {PAYMENT_MODE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                step="0.01"
                className="h-10 px-2 border border-slate-200 rounded-md text-sm tabular-nums"
                placeholder="0.00"
                value={row.amount}
                onChange={(e) => updatePart(index, { amount: e.target.value })}
              />
              {parts.length > 1 ? (
                <button
                  type="button"
                  className="h-10 text-slate-400 hover:text-red-700"
                  onClick={() => onPartsChange(parts.filter((_, i) => i !== index))}
                  aria-label="Remove line"
                >
                  ×
                </button>
              ) : <span />}
            </div>
          ))}
          <button
            type="button"
            className="text-xs text-blue-600 hover:underline"
            onClick={() => onPartsChange([...parts, { mode: 'cash', amount: '' }])}
          >
            + Add another mode
          </button>
        </div>
      ) : (
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Payment Mode</label>
          <select value={mode} onChange={(e) => onModeChange(e.target.value)} className="input-field text-sm">
            {PAYMENT_MODE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
      )}

      {!split && (
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Amount Paid Now</label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={paidAmount}
            onChange={(e) => onPaidAmountChange(e.target.value === '' ? '' : Number(e.target.value))}
            className="input-field text-sm"
            placeholder="0.00"
          />
        </div>
      )}

      {!hideToggle && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <button type="button" onClick={fillFull} className="text-blue-600 hover:underline">
            Pay full amount
          </button>
          <span className="text-gray-500">
            Entered {money(entered)}
            {Number(billTotal) > 0 ? ` · Left ${money(remaining)}` : ''}
          </span>
        </div>
      )}
    </div>
  );
}

function settleBill(bill, extraValue, extraMode, roundOff) {
  const subtotal = Number(bill?.subtotal) || 0;
  const gst = Number(bill?.totalGST) || 0;
  const statedTotal = Number(bill?.totalAmount);
  const statedDue = Number(bill?.dueAmount);
  const advanceKnown = Number(bill?.advanceAmount) || 0;
  const paidKnown = Number(bill?.paidAmount);
  if (!subtotal && !gst && !bill?.items?.length && (Number.isFinite(statedTotal) || Number.isFinite(statedDue))) {
    const totalNow = Number.isFinite(statedTotal) ? statedTotal : advanceKnown + (Number.isFinite(statedDue) ? statedDue : 0);
    const paid = Number.isFinite(paidKnown)
      ? paidKnown
      : Math.max(0, totalNow - advanceKnown - (Number.isFinite(statedDue) ? statedDue : 0));
    const extraRaw = Math.max(0, Number(extraValue) || 0);
    const extra = extraMode === 'percent' ? totalNow * (extraRaw / 100) : extraRaw;
    const round = Number(Number(roundOff) || 0);
    const previousRound = Number(bill?.roundOff) || 0;
    const total = Number(Math.max(0, totalNow - extra + round - previousRound).toFixed(2));
    const due = Number(Math.max(0, total - paid - advanceKnown).toFixed(2));
    return {
      base: totalNow,
      subtotal: totalNow,
      gst: 0,
      currentDiscount: Number(bill?.discountAmount) || 0,
      extra,
      discountAmount: (Number(bill?.discountAmount) || 0) + extra,
      round,
      total,
      paid,
      advance: advanceKnown,
      due,
    };
  }
  const base = subtotal + gst;
  const currentDiscount = Number(bill?.discountAmount) || 0;
  const extraRaw = Math.max(0, Number(extraValue) || 0);
  const extra = extraMode === 'percent' ? base * (extraRaw / 100) : extraRaw;
  const discountAmount = Math.min(base, Number((currentDiscount + extra).toFixed(2)));
  const round = Number(Number(roundOff) || 0);
  const total = Number(Math.max(0, base - discountAmount + round).toFixed(2));
  const paid = Number(bill?.paidAmount) || 0;
  const advance = Number(bill?.advanceAmount) || 0;
  const due = Number(Math.max(0, total - paid - advance).toFixed(2));
  return { base, subtotal, gst, currentDiscount, extra, discountAmount, round, total, paid, advance, due };
}

export function RecordPaymentForm({ bill, dueAmount, pending, onSubmit }) {
  const [loaded, setLoaded] = React.useState(null);
  const [loadingBill, setLoadingBill] = React.useState(false);

  useEffect(() => {
    const rich = bill && (bill.subtotal != null || Array.isArray(bill.items));
    if (!bill?._id || rich) {
      setLoaded(bill || null);
      setLoadingBill(false);
      return undefined;
    }
    let cancel = false;
    setLoadingBill(true);
    api.get(`/billing/${bill._id}`)
      .then((res) => { if (!cancel) setLoaded(res.data?.data || bill); })
      .catch(() => { if (!cancel) setLoaded(bill); })
      .finally(() => { if (!cancel) setLoadingBill(false); });
    return () => { cancel = true; };
  }, [bill]);

  const source = loaded || bill || { dueAmount, subtotal: dueAmount, totalAmount: dueAmount, discountAmount: 0, totalGST: 0, paidAmount: 0, advanceAmount: 0 };
  const [split, setSplit] = React.useState(false);
  const [parts, setParts] = React.useState(emptySplitParts);
  const [mode, setMode] = React.useState(source.paymentMode && source.paymentMode !== 'multiple' ? source.paymentMode : 'cash');
  const [amount, setAmount] = React.useState(source.dueAmount ?? dueAmount ?? '');
  const [extraMode, setExtraMode] = React.useState('amount');
  const [extra, setExtra] = React.useState('');
  const [roundOff, setRoundOff] = React.useState(source.roundOff ? String(source.roundOff) : '');
  const [reference, setReference] = React.useState('');
  const [more, setMore] = React.useState(false);

  const preview = settleBill(source, extra, extraMode, roundOff);
  const roundOffValue = Number(roundOff) || 0;
  const roundOffOk = roundOffValue >= -10 && roundOffValue <= 10;
  const overDiscount = preview.total + 0.009 < preview.paid + preview.advance;

  const handed = Number(amount) || 0;
  const splitSum = split ? splitPartsTotal(parts) : 0;
  const useSplit = split && splitSum > 0.009;
  const applied = useSplit ? Math.min(splitSum, preview.due) : Math.min(handed, preview.due);
  const stillDue = Number(Math.max(0, preview.due - applied).toFixed(2));
  const change = mode === 'cash' || useSplit
    ? Number(Math.max(0, handed - preview.due).toFixed(2))
    : 0;
  const nonCashOver = !useSplit && mode !== 'cash' && handed > preview.due + 0.009;
  const splitOver = useSplit && splitSum > preview.due + 0.009;
  const cashShort = false;

  const nearestRupee = () => {
    const before = preview.base - preview.discountAmount;
    setRoundOff(String(Number((Math.round(before) - before).toFixed(2))));
  };

  const waiveBalance = () => {
    const open = settleBill(source, 0, 'amount', roundOff);
    setExtraMode('amount');
    setExtra(open.due ? String(open.due) : '');
    setSplit(false);
    setAmount(0);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (nonCashOver || cashShort || splitOver || !roundOffOk || overDiscount) return;
        const lines = split ? splitPartsPayload(parts) : [];
        const payMode = split
          ? (new Set(lines.map((row) => row.mode)).size > 1 ? 'multiple' : (lines[0]?.mode || 'cash'))
          : mode;
        const adjusted = Math.abs(preview.extra) > 0.009 || Math.abs(preview.round - (Number(source.roundOff) || 0)) > 0.009;
        const note = change > 0.009 ? `Cash returned ${money(change)}` : '';
        onSubmit({
          amount: applied,
          mode: payMode,
          payments: lines.length ? lines : undefined,
          reference: reference.trim(),
          remarks: note,
          due: preview.due,
          tendered: handed,
          change,
          adjusted,
          ...(adjusted ? { discountAmount: preview.discountAmount, roundOff: preview.round } : {}),
        });
      }}
      className="pay-apple"
    >
      <div className="pay-apple__hero">
        <p className="pay-apple__label">Due today</p>
        <p className="pay-apple__amount">{money(preview.due)}</p>
        {loadingBill && <p className="pay-apple__hint">Updating…</p>}
      </div>

      <div className="pay-apple__group">
        <p className="pay-apple__caption">Payment method</p>
        <div className="pay-apple__segment">
          {PAYMENT_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => { setMode(opt.value); setSplit(false); }}
              className={mode === opt.value && !split ? 'is-on' : ''}
            >
              {opt.label.replace('GPay / UPI', 'UPI')}
            </button>
          ))}
        </div>
      </div>

      <div className="pay-apple__group">
        <div className="pay-apple__card">
          <label className="pay-apple__row">
            <span>Patient paid</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
            />
          </label>
          <div className="pay-apple__divider" />
          <div className="pay-apple__row pay-apple__row--static">
            <span>Return</span>
            <strong className={change > 0.009 ? 'is-return' : ''}>{money(change)}</strong>
          </div>
          {stillDue > 0.009 && handed > 0 && (
            <>
              <div className="pay-apple__divider" />
              <div className="pay-apple__row pay-apple__row--static">
                <span>Still due</span>
                <strong className="is-due">{money(stillDue)}</strong>
              </div>
            </>
          )}
        </div>
        {handed > preview.due + 0.009 && mode === 'cash' && (
          <p className="pay-apple__footnote">Bill {money(preview.due)} · Paid {money(handed)} · Return {money(change)}</p>
        )}
        {nonCashOver && <p className="pay-apple__error">Choose Cash to accept more than the due amount.</p>}
        {splitOver && <p className="pay-apple__error">Split total is higher than the amount due.</p>}
      </div>

      <div className="pay-apple__group">
        <button type="button" className="pay-apple__link" onClick={() => setMore((open) => !open)}>
          {more ? 'Hide options' : 'More options'}
        </button>
        {more && (
          <div className="pay-apple__card pay-apple__card--stack">
            <label className="pay-apple__field">
              <span>Discount</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={extraMode === 'amount' ? extra : ''}
                onChange={(e) => { setExtraMode('amount'); setExtra(e.target.value); }}
                placeholder="0"
                disabled={loadingBill}
              />
            </label>
            <label className="pay-apple__field">
              <span>Round off</span>
              <input
                type="number"
                step="0.01"
                value={roundOff}
                onChange={(e) => setRoundOff(e.target.value)}
                placeholder="0"
                disabled={loadingBill}
              />
            </label>
            <div className="pay-apple__actions">
              <button type="button" onClick={nearestRupee}>Nearest rupee</button>
              <button type="button" onClick={waiveBalance}>Clear balance</button>
            </div>
            <label className="pay-apple__check">
              <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />
              <span>Split payment</span>
            </label>
            {split && (
              <SplitPaymentBox
                split
                hideToggle
                onSplitChange={setSplit}
                mode={mode}
                onModeChange={setMode}
                parts={parts}
                onPartsChange={setParts}
                paidAmount={amount}
                onPaidAmountChange={setAmount}
                billTotal={preview.due}
              />
            )}
            <label className="pay-apple__field">
              <span>Reference</span>
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="UPI / cheque"
                maxLength={80}
              />
            </label>
            {!roundOffOk && <p className="pay-apple__error">Round off must stay between −10 and 10.</p>}
            {overDiscount && <p className="pay-apple__error">Discount is larger than the open balance.</p>}
          </div>
        )}
      </div>

      <div className="pay-apple__footer">
        <button
          type="submit"
          disabled={pending || loadingBill || !roundOffOk || overDiscount || nonCashOver || cashShort || splitOver}
          className="pay-apple__cta"
        >
          {pending ? 'Saving…' : change > 0.009 ? `Continue · Return ${money(change)}` : 'Continue'}
        </button>
      </div>

      <style>{`
        .pay-apple {
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
          background: #f5f5f7;
          color: #1d1d1f;
          -webkit-font-smoothing: antialiased;
        }
        .pay-apple__hero {
          padding: 28px 24px 8px;
          text-align: center;
        }
        .pay-apple__label {
          margin: 0;
          font-size: 13px;
          font-weight: 500;
          color: #6e6e73;
          letter-spacing: -0.01em;
        }
        .pay-apple__amount {
          margin: 6px 0 0;
          font-size: 44px;
          line-height: 1.05;
          font-weight: 600;
          letter-spacing: -0.04em;
          font-variant-numeric: tabular-nums;
        }
        .pay-apple__hint {
          margin: 8px 0 0;
          font-size: 12px;
          color: #86868b;
        }
        .pay-apple__group {
          padding: 12px 20px;
        }
        .pay-apple__caption {
          margin: 0 0 8px 4px;
          font-size: 12px;
          font-weight: 500;
          color: #6e6e73;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }
        .pay-apple__segment {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 1px;
          padding: 3px;
          background: #e8e8ed;
          border-radius: 12px;
          overflow: hidden;
        }
        .pay-apple__segment button {
          height: 36px;
          border: 0;
          background: transparent;
          color: #1d1d1f;
          font: inherit;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          border-radius: 10px;
        }
        .pay-apple__segment button.is-on {
          background: #fff;
          box-shadow: 0 1px 2px rgba(0,0,0,0.08);
        }
        .pay-apple__card {
          background: #fff;
          border-radius: 16px;
          overflow: hidden;
          box-shadow: 0 1px 2px rgba(0,0,0,0.04);
        }
        .pay-apple__card--stack {
          padding: 4px 16px 14px;
          margin-top: 10px;
        }
        .pay-apple__row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          min-height: 52px;
          padding: 0 16px;
          margin: 0;
        }
        .pay-apple__row span {
          font-size: 15px;
          color: #1d1d1f;
        }
        .pay-apple__row input {
          width: 140px;
          border: 0;
          outline: none;
          text-align: right;
          font: inherit;
          font-size: 22px;
          font-weight: 600;
          letter-spacing: -0.03em;
          font-variant-numeric: tabular-nums;
          background: transparent;
          color: #1d1d1f;
        }
        .pay-apple__row--static strong {
          font-size: 22px;
          font-weight: 600;
          letter-spacing: -0.03em;
          font-variant-numeric: tabular-nums;
        }
        .pay-apple__row--static strong.is-return { color: #248a3d; }
        .pay-apple__row--static strong.is-due { color: #bf4800; }
        .pay-apple__divider {
          height: 1px;
          margin-left: 16px;
          background: #d2d2d7;
          opacity: 0.55;
        }
        .pay-apple__footnote {
          margin: 8px 4px 0;
          font-size: 12px;
          color: #6e6e73;
        }
        .pay-apple__error {
          margin: 8px 4px 0;
          font-size: 12px;
          color: #d70015;
        }
        .pay-apple__link {
          display: block;
          width: 100%;
          border: 0;
          background: transparent;
          color: #0071e3;
          font: inherit;
          font-size: 15px;
          font-weight: 500;
          text-align: center;
          cursor: pointer;
          padding: 4px 0;
        }
        .pay-apple__field {
          display: block;
          padding: 10px 0 4px;
        }
        .pay-apple__field span {
          display: block;
          margin-bottom: 6px;
          font-size: 12px;
          color: #6e6e73;
        }
        .pay-apple__field input {
          width: 100%;
          height: 40px;
          border: 0;
          border-radius: 10px;
          background: #f5f5f7;
          padding: 0 12px;
          font: inherit;
          font-size: 15px;
          outline: none;
        }
        .pay-apple__actions {
          display: flex;
          gap: 16px;
          padding: 4px 0 10px;
        }
        .pay-apple__actions button {
          border: 0;
          background: transparent;
          color: #0071e3;
          font: inherit;
          font-size: 13px;
          cursor: pointer;
          padding: 0;
        }
        .pay-apple__check {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 8px 0 12px;
          font-size: 15px;
        }
        .pay-apple__footer {
          padding: 8px 20px 22px;
        }
        .pay-apple__cta {
          width: 100%;
          height: 48px;
          border: 0;
          border-radius: 980px;
          background: #0071e3;
          color: #fff;
          font: inherit;
          font-size: 16px;
          font-weight: 600;
          letter-spacing: -0.01em;
          cursor: pointer;
        }
        .pay-apple__cta:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }
      `}</style>
    </form>
  );
}

import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../services/api';
import Modal from '../common/Modal';
import { isSuperAdmin, normalizeRole } from '../../utils/roles';
import { isThangamHospital } from '../../utils/hospitalA';
import { useBranding } from '../../hooks/useBranding';

const toLocalInput = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** Super Admin everywhere. Thangam Admin can change the invoice date too. */
export default function ChangeBillDateButton({ bill, onChanged, queryKeys = [], className = '' }) {
  const user = useSelector((s) => s.auth?.user);
  const { branding } = useBranding();
  const thangamAdmin = normalizeRole(user?.role) === 'Admin' && isThangamHospital(user?.organization, branding);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [reason, setReason] = useState('');
  const billId = bill?._id || bill?.id;

  const saveMut = useMutation({
    mutationFn: () => api.put(`/billing/${billId}/bill-date`, {
      billDate: new Date(draft).toISOString(),
      reason,
    }).then((r) => r.data),
    onSuccess: (res) => {
      toast.success(res.message || 'Bill date updated');
      setOpen(false);
      qc.invalidateQueries({ queryKey: ['bills'] });
      qc.invalidateQueries({ queryKey: ['billStats'] });
      if (billId) qc.invalidateQueries({ queryKey: ['bill', billId] });
      queryKeys.forEach((key) => qc.invalidateQueries({ queryKey: key }));
      onChanged?.(res);
    },
    onError: (err) => toast.error(err.response?.data?.message || 'Could not change the bill date'),
  });

  if ((!isSuperAdmin(user) && !thangamAdmin) || !billId) return null;

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setDraft(toLocalInput(bill.createdAt));
          setReason('');
          setOpen(true);
        }}
        className={className || 'mt-1 inline-flex items-center rounded-md bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-200'}
      >
        Change bill date
      </button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Change bill date" size="sm">
        <form
          className="p-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft) {
              toast.error('Choose the bill date');
              return;
            }
            saveMut.mutate();
          }}
        >
          <p className="text-sm text-gray-600">
            {bill.billNumber || 'Bill'}
            {bill.patient?.name ? ` · ${bill.patient.name}` : ''}
          </p>
          <p className="text-xs text-gray-500">
            This date is printed on the invoice. Super Admin can change it. At Thangam, Admin can change it too.
          </p>
          <div>
            <label className="block text-sm font-medium mb-1">New bill date</label>
            <input
              type="datetime-local"
              className="input-field"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Reason</label>
            <input
              className="input-field"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why this date is being corrected"
            />
          </div>
          <div className="flex gap-3">
            <button type="button" onClick={() => setOpen(false)} className="btn-secondary flex-1 justify-center">Cancel</button>
            <button type="submit" disabled={saveMut.isPending} className="btn-primary flex-1 justify-center">
              {saveMut.isPending ? 'Saving...' : 'Save date'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

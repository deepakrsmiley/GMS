import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { hasPermission } from '../constants/permissions';
import { Plus, Printer, CheckCircle, Eye, Wallet, Pencil, Trash2, Search } from 'lucide-react';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import api from '../services/api';
import Modal from '../components/common/Modal';
import DataTable from '../components/common/DataTable';
import LabReportTemplate from '../components/lab/LabReportTemplate';
import LabOrderCreateModal from '../components/lab/LabOrderCreateModal';
import LabCollectPaymentModal from '../components/lab/LabCollectPaymentModal';
import ChangeBillDateButton from '../components/billing/ChangeBillDateButton';
import LabDayReport, { LabDateRangeBar, labRangeFromPreset } from '../components/lab/LabDayReport';
import WorkflowStrip from '../components/workflow/WorkflowStrip';
import {
  LAB_PROFILES,
  getProfileTests,
  getTestMeta,
  STATUS_LABELS,
  ORDER_SOURCE_LABELS,
} from '../constants/labProfiles';
import { analyzeResult, FLAG_STYLES, labSectionRank, tidyTestName } from '../utils/labResultAnalyzer';
import { istCalendarDate } from '../utils/istDate';
import { labCatalogFromMaster } from '../utils/labCatalog';
import { isThangamHospital } from '../utils/hospitalA';
import '../styles/labOrder.css';

const shortProfileName = (name = '') => {
  const m = String(name).match(/^([^(]+)/);
  return (m ? m[1] : name).trim() || 'Other';
};

const rowsWithSections = (rows, profileName) => {
  let section = shortProfileName(profileName);
  return (rows || []).flatMap((meta) => {
    if (meta.isSection) {
      section = meta.testName || section;
      return [];
    }
    return [{ ...meta, section }];
  });
};

const flagLabel = (flag) => {
  if (!flag || flag === 'NA') return '—';
  if (flag === 'CRITICAL_LOW' || flag === 'CRITICAL_HIGH' || flag === 'Critical') return 'Critical';
  if (flag === 'NORMAL' || flag === 'Normal') return 'Normal';
  if (flag === 'HIGH' || flag === 'High') return 'High';
  if (flag === 'LOW' || flag === 'Low') return 'Low';
  if (flag === 'ABNORMAL') return 'Abnormal';
  return String(flag).replace(/_/g, ' ');
};

const labIsBilled = (row) => {
  const bill = row?.bill;
  if (!bill) return false;
  const status = typeof bill === 'object' ? bill.status : '';
  return status !== 'cancelled' && status !== 'refunded';
};

const flagStyleKey = (flag) => {
  if (flag === 'Normal') return 'NORMAL';
  if (flag === 'High') return 'HIGH';
  if (flag === 'Low') return 'LOW';
  if (flag === 'Critical') return 'CRITICAL_HIGH';
  return flag || 'NA';
};

const autoAnalyze = (value, row, patient = {}) => analyzeResult({
  value,
  referenceRange: row.normalRange || row.referenceRange,
  criticalLow: row.criticalLow,
  criticalHigh: row.criticalHigh,
  patient,
});

const hasResultValue = (value) => String(value ?? '').trim() !== '';

const toDatetimeLocal = (value) => {
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const emptyManualRow = () => ({
  testName: '',
  profileName: 'Manual',
  section: 'Manual',
  value: '',
  unit: '',
  normalRange: '',
  referenceRange: '',
  flag: 'NA',
  included: true,
  custom: true,
});

const asDoctorId = (value) => {
  if (!value) return '';
  if (typeof value === 'object') return String(value._id || '');
  return String(value);
};

const formatDoctorOption = (d) => {
  if (!d?.name) return 'Doctor';
  const cleaned = String(d.name).replace(/^(dr\.?\s*)+/i, '').trim();
  const label = cleaned ? `Dr. ${cleaned}` : 'Doctor';
  return d.specialization ? `${label} — ${d.specialization}` : label;
};

/** Build result rows grouped by CBC / LFT / RFT profile order */
const buildResultFields = (labOrder, catalog = LAB_PROFILES) => {
  const profileNames = (labOrder.profiles?.length
    ? labOrder.profiles
    : String(labOrder.testProfile || '').split(/\s*\+\s*/))
    .map((n) => n.trim())
    .filter(Boolean);

  const orderTests = [...(labOrder.tests || [])];
  const usedIdx = new Set();
  const fields = [];

  const pushRow = (t, profileName, meta = {}) => {
    fields.push({
      testName: tidyTestName(t.testName),
      profileName: profileName || t.profileName || '',
      section: meta.section || shortProfileName(profileName || t.profileName || 'Other'),
      value: '',
      unit: meta.unit || t.unit || '',
      normalRange: meta.normalRange || t.normalRange || '',
      method: t.method || meta.method || '',
      criticalLow: meta.criticalLow,
      criticalHigh: meta.criticalHigh,
      flag: 'NA',
      referenceRange: meta.normalRange || t.normalRange || '',
      included: false,
      custom: false,
    });
  };

  profileNames.forEach((profileName) => {
    const metaRows = rowsWithSections(getProfileTests(profileName, catalog), profileName);
    const parameterRows = metaRows.filter((meta) => !meta.isSection);
    const owned = orderTests
      .map((t, i) => ({ t, i }))
      .filter(({ t, i }) => !usedIdx.has(i) && (
        String(t.profileName || '').trim() === profileName
        || String(t.testName || '').trim() === profileName
      ));
    const onlyPackageName = owned.length > 0
      && owned.every(({ t }) => String(t.testName || '').trim() === profileName);
    if (parameterRows.length > 1 && (owned.length === 0 || onlyPackageName)) {
      metaRows.forEach((meta) => {
        const idx = orderTests.findIndex((t, i) => !usedIdx.has(i) && t.testName === meta.testName);
        if (idx >= 0) {
          usedIdx.add(idx);
          pushRow(orderTests[idx], profileName, meta);
          return;
        }
        pushRow({
          testName: meta.testName,
          unit: meta.unit || '',
          normalRange: meta.normalRange || '',
          method: meta.method || '',
          isSection: !!meta.isSection,
        }, profileName, meta);
      });
      owned.forEach(({ i, t }) => {
        if (String(t.testName || '').trim() === profileName) usedIdx.add(i);
      });
      return;
    }
    if (!metaRows.length) return;
    metaRows.forEach((meta) => {
      const idx = orderTests.findIndex((t, i) => !usedIdx.has(i) && t.testName === meta.testName);
      if (idx < 0) return;
      usedIdx.add(idx);
      pushRow(orderTests[idx], profileName, meta);
    });
  });

  orderTests.forEach((t, idx) => {
    if (usedIdx.has(idx)) return;
    const profileName = t.profileName || profileNames.find((p) => getProfileTests(p, catalog).some((m) => m.testName === t.testName && !m.isSection)) || profileNames[0] || 'Other';
    const meta = getTestMeta(t.testName, getProfileTests(profileName, catalog));
    pushRow(t, profileName, {
      unit: t.unit || meta.unit,
      normalRange: t.normalRange || meta.normalRange,
      criticalLow: meta.criticalLow,
      criticalHigh: meta.criticalHigh,
    });
  });

  const unusedSaved = [...(labOrder.results || [])];
  const merged = fields.map((field) => {
    const idx = unusedSaved.findIndex((s) => s.testName === field.testName);
    if (idx < 0) return field;
    const saved = unusedSaved.splice(idx, 1)[0];
    const value = saved.value ?? '';
    return {
      ...field,
      value,
      unit: saved.unit || field.unit,
      normalRange: saved.normalRange || field.normalRange,
      referenceRange: saved.referenceRange || saved.normalRange || field.referenceRange,
      method: saved.method || field.method,
      remarks: saved.remarks || '',
      flag: saved.flag || (hasResultValue(value) ? field.flag : 'NA'),
      included: hasResultValue(value),
    };
  });

  unusedSaved.forEach((saved) => {
    if (!saved.testName) return;
    merged.push({
      testName: saved.testName,
      profileName: saved.section || 'Manual',
      section: saved.section || 'Manual',
      value: saved.value || '',
      unit: saved.unit || '',
      normalRange: saved.normalRange || '',
      referenceRange: saved.referenceRange || saved.normalRange || '',
      criticalLow: saved.criticalLow,
      criticalHigh: saved.criticalHigh,
      flag: saved.flag || 'NA',
      included: hasResultValue(saved.value),
      custom: true,
    });
  });

  merged.sort((a, b) => labSectionRank(a.section) - labSectionRank(b.section));
  return merged;
};

const selectedEnteredResults = (fields) => fields
  .filter((r) => r.included && hasResultValue(r.testName) && hasResultValue(r.value))
  .map((r) => ({
    testName: r.testName,
    section: r.section || shortProfileName(r.profileName),
    method: r.method,
    value: r.value,
    unit: r.unit,
    normalRange: r.normalRange,
    referenceRange: r.referenceRange || r.normalRange,
    criticalLow: r.criticalLow,
    criticalHigh: r.criticalHigh,
    remarks: r.remarks,
    flag: r.flag,
  }));

export default function LabPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useSelector((s) => s.auth);
  const isLabTech = hasPermission(user, 'UPDATE_LAB_REPORT') || hasPermission(user, 'UPDATE_LAB_ORDER');
  const canCreateOrders = hasPermission(user, 'CREATE_LAB_ORDER');
  const canBill = hasPermission(user, 'CREATE_BILLING');
  const modalMode = isLabTech ? 'full' : 'request';

  const [page, setPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);
  const [appendTo, setAppendTo] = useState(null);
  const [prefillPatient, setPrefillPatient] = useState(null);
  const [prefillOp, setPrefillOp] = useState('');
  const [showResults, setShowResults] = useState(null);
  const [showViewResult, setShowViewResult] = useState(null);
  const [collectLab, setCollectLab] = useState(null);
  const [printData, setPrintData] = useState(null);
  const [tab, setTab] = useState(
    searchParams.get('tab') === 'reports'
      ? 'reports'
      : searchParams.get('tab') === 'bills'
        ? 'bills'
        : searchParams.get('tab') === 'daily'
          ? 'daily'
          : 'orders',
  );
  const [desk, setDesk] = useState(
    searchParams.get('desk')
    || (hasPermission(user, 'CREATE_LAB_ORDER') && !isLabTech ? 'reception' : 'lab_desk'),
  );
  const todayIso = istCalendarDate();
  const [reportPreset, setReportPreset] = useState('today');
  const [reportFrom, setReportFrom] = useState(todayIso);
  const [reportTo, setReportTo] = useState(todayIso);
  const [reportSearch, setReportSearch] = useState('');
  const [reportQ, setReportQ] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderQ, setOrderQ] = useState('');
  const qc = useQueryClient();
  const testMasterQ = useQuery({
    queryKey: ['test-master'],
    queryFn: () => api.get('/test-master').then((r) => r.data.data || []),
  });
  const labCatalog = useMemo(
    () => labCatalogFromMaster(testMasterQ.data || [], user?.organization).catalog,
    [testMasterQ.data, user?.organization],
  );

  const { register: resReg, handleSubmit: resSubmit, reset: resReset, getValues: getResValues } = useForm();
  const [resultFields, setResultFields] = useState([]);
  const [showReportEnteredTime, setShowReportEnteredTime] = useState(true);
  const [reportEnteredAt, setReportEnteredAt] = useState('');
  const [referringDoctorId, setReferringDoctorId] = useState('');

  useEffect(() => {
    const urlTab = searchParams.get('tab');
    if (urlTab === 'reports') setTab('reports');
    else if (urlTab === 'bills') setTab('bills');
    else if (urlTab === 'daily') setTab('daily');
    else if (urlTab === 'orders') setTab('orders');
    const urlDesk = searchParams.get('desk');
    if (urlDesk && ['reception', 'lab_desk', 'nurse_ip'].includes(urlDesk)) setDesk(urlDesk);
  }, [searchParams]);

  useEffect(() => {
    const patientId = searchParams.get('patient');
    const opId = searchParams.get('op');
    if (!patientId || !canCreateOrders) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await api.get(`/patients/${patientId}`);
        if (cancelled) return;
        setPrefillPatient(r.data.data);
        setPrefillOp(opId || '');
        setAppendTo(null);
        setShowCreate(true);
        setDesk('reception');
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, [searchParams, canCreateOrders]);

  const reportRange = labRangeFromPreset(reportPreset, reportFrom, reportTo);

  const { data, isLoading } = useQuery({
    queryKey: ['labTests', page, tab, desk, reportRange.from, reportRange.to, reportQ, orderQ],
    enabled: tab !== 'bills' && tab !== 'daily',
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: tab === 'reports' ? '50' : '20',
        sort: '-createdAt',
      });
      if (tab === 'reports') {
        params.set('status', 'completed');
        params.set('from', reportRange.from);
        params.set('to', reportRange.to);
        if (reportQ) params.set('q', reportQ);
      } else if (desk) {
        params.set('orderSource', desk);
        if (orderQ) params.set('q', orderQ);
      }
      return api.get(`/lab?${params}`).then((r) => r.data);
    },
  });

  const { data: labBillsData, isLoading: labBillsLoading } = useQuery({
    queryKey: ['labBills', page, reportRange.from, reportRange.to, reportQ],
    enabled: tab === 'bills',
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
        from: reportRange.from,
        to: reportRange.to,
      });
      if (reportQ) params.set('q', reportQ);
      return api.get(`/lab/bills?${params}`).then((r) => r.data);
    },
  });

  const { data: dashData } = useQuery({
    queryKey: ['labDash'],
    queryFn: () => api.get('/lab/dashboard').then((r) => r.data.data),
    enabled: isLabTech,
  });

  const { data: brandingData } = useQuery({
    queryKey: ['branding'],
    queryFn: () => api.get('/branding').then((r) => r.data.data),
    staleTime: 1000 * 60 * 5,
  });

  const { data: doctorsList = [] } = useQuery({
    queryKey: ['allDoctors'],
    queryFn: () => api.get('/staff/doctors').then((r) => r.data.data || []).catch(() => []),
    staleTime: 5 * 60 * 1000,
  });

  const openNewOrder = () => {
    setAppendTo(null);
    setPrefillPatient(null);
    setPrefillOp('');
    setShowCreate(true);
  };

  const openAddMoreTests = (row) => {
    setAppendTo(row);
    setPrefillPatient(null);
    setPrefillOp('');
    setShowCreate(true);
  };

  const statusMut = useMutation({
    mutationFn: ({ id, status }) => api.put(`/lab/${id}/status`, { status }),
    onSuccess: (_d, vars) => {
      toast.success(`Status → ${STATUS_LABELS[vars.status] || vars.status}`);
      qc.invalidateQueries(['labTests']);
      qc.invalidateQueries(['labDash']);
    },
    onError: (e) => toast.error(e?.response?.data?.message || 'Status update failed'),
  });

  const resultsMut = useMutation({
    mutationFn: ({ id, data: body }) => api.put(`/lab/${id}/results`, body),
    onSuccess: (_d, vars) => {
      toast.success(vars?.wasCompleted ? 'Report updated' : 'Results saved!');
      qc.invalidateQueries(['labTests']);
      qc.invalidateQueries(['labDash']);
      setShowResults(null);
      resReset();
      setResultFields([]);
      setReferringDoctorId('');
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to save'),
  });

  const handlePrintBill = async (billId, billNumber) => {
    if (!billId) {
      toast.error('No bill on this order yet — click Collect first');
      return;
    }
    try {
      const response = await api.get(`/billing/${billId}/print?size=A5`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${billNumber || 'lab-bill'}.pdf`;
      link.click();
      setTimeout(() => window.URL.revokeObjectURL(url), 60000);
    } catch {
      toast.error('Could not open the lab bill PDF');
    }
  };

  const handlePrint = async (test) => {
    try {
      if (Array.isArray(test?.results) && (test.results.length > 0 || test.status !== 'completed')) {
        setPrintData({ branding: brandingData, labTest: test });
        return;
      }
      const id = test?._id || test?.id;
      const full = await api.get(`/lab/${id}`).then((r) => r.data.data);
      setPrintData({ branding: brandingData, labTest: full });
    } catch {
      toast.error('Could not load report for print');
    }
  };

  useEffect(() => {
    if (!printData) return undefined;

    let cancelled = false;
    const handleAfterPrint = () => setPrintData(null);
    window.addEventListener('afterprint', handleAfterPrint);

    const runPrint = async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const root = document.getElementById('lab-report-print-root');
      const imgs = root ? Array.from(root.querySelectorAll('img')) : [];
      await Promise.all(
        imgs.map((img) => {
          if (img.complete) return Promise.resolve();
          return Promise.race([
            new Promise((res) => { img.onload = res; img.onerror = res; }),
            new Promise((res) => setTimeout(res, 1200)),
          ]);
        }),
      );
      if (!cancelled) window.print();
    };

    const timer = setTimeout(runPrint, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, [printData]);

  const openResultsEditor = async (row) => {
    let source = row;
    if (row?._id) {
      try {
        source = await api.get(`/lab/${row._id}`).then((r) => r.data.data);
      } catch {
        source = row;
      }
    }
    setResultFields(buildResultFields(source, labCatalog));
    setShowReportEnteredTime(source.showReportEnteredTime !== false);
    setReportEnteredAt(toDatetimeLocal(source.reportGeneratedAt));
    setReferringDoctorId(asDoctorId(source.doctor));
    resReset({ remarks: source.remarks || '' });
    setShowResults(source);
  };

  const patchResultField = (index, patch) => {
    setResultFields((prevFields) => prevFields.map((f, fi) => (fi === index ? { ...f, ...patch } : f)));
  };

  const statusColors = {
    pending: 'badge-gray',
    sample_collected: 'badge-yellow',
    processing: 'badge-blue',
    completed: 'badge-green',
    cancelled: 'badge-red',
  };

  const statusLabel = (s) => STATUS_LABELS[s] || String(s || '').replace(/_/g, ' ');

  const columns = [
    {
      key: 'uhid',
      header: 'UHID',
      render: (r) => (
        <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
          {r.patient?.patientId || '—'}
        </span>
      ),
    },
    {
      key: 'labNumber',
      header: 'Lab No',
      render: (r) => <span className="font-mono text-sm text-slate-600">{r.labNumber}</span>,
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (r) => (
        <div>
          <p className="font-medium text-gray-900 dark:text-white">{r.patient?.name}</p>
          <p className="text-xs text-gray-400">{r.patient?.age}yr · {r.patient?.gender}</p>
          {r.patient?.phone && <p className="text-xs text-slate-500">{r.patient.phone}</p>}
        </div>
      ),
    },
    {
      key: 'tests',
      header: 'Profile / Tests',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-indigo-600">
            {(r.profiles?.length ? r.profiles.join(' + ') : r.testProfile) || '—'}
          </p>
          <p className="text-xs text-gray-500">{r.tests?.length || 0} params</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Lab status',
      render: (r) => (
        <div>
          <span className={statusColors[r.status]}>{statusLabel(r.status)}</span>
          {r.priority && r.priority !== 'routine' && (
            <span className="ml-1 text-[10px] font-bold uppercase text-red-600">{r.priority}</span>
          )}
        </div>
      ),
    },
    {
      key: 'payment',
      header: 'Payment',
      render: (r) => {
        const billed = labIsBilled(r);
        const billNo = typeof r.bill === 'object' ? r.bill.billNumber : '';
        if (r.ipAdmission) {
          return <span className="text-[11px] text-slate-500">IP — bill at discharge</span>;
        }
        if (billed) {
          const billId = typeof r.bill === 'object' ? r.bill._id : r.bill;
          return (
            <button
              type="button"
              className="text-[11px] font-semibold text-emerald-700 hover:underline"
              onClick={(e) => { e.stopPropagation(); handlePrintBill(billId, billNo); }}
            >
              Paid{billNo ? ` · ${billNo}` : ''}
            </button>
          );
        }
        const amt = (r.tests || []).filter((t) => t.status !== 'cancelled').reduce((s, t) => s + (Number(t.price) || 0), 0)
          || Number(r.totalAmount) || 0;
        return (
          <span className="text-[11px] font-semibold text-amber-700">
            Unbilled{amt ? ` · ₹${amt}` : ''}
          </span>
        );
      },
    },
    {
      key: 'createdAt',
      header: 'Requested',
      render: (r) => (
        <div className="text-xs text-gray-500">
          <div>{new Date(r.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
          {r.createdBy?.name && <div className="text-[10px]">by {r.createdBy.name}</div>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (r) => (
        <div className="flex gap-2 items-center flex-wrap justify-end">
          {canCreateOrders && !['completed', 'cancelled'].includes(r.status) && !labIsBilled(r) && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); openAddMoreTests(r); }}
              className="text-xs bg-indigo-50 text-indigo-700 px-2.5 py-1 rounded-lg font-medium"
              title="Add more tests to the SAME Lab No."
            >
              + More tests
            </button>
          )}
          {canBill && !r.ipAdmission && !labIsBilled(r) && r.status !== 'cancelled' && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setCollectLab(r); }}
              className="text-xs bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-lg font-medium flex items-center gap-1"
            >
              <Wallet size={11} /> Collect
            </button>
          )}
          {r.status === 'pending' && isLabTech && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); statusMut.mutate({ id: r._id, status: 'sample_collected' }); }}
              className="text-xs bg-yellow-100 text-yellow-700 px-2.5 py-1 rounded-lg font-medium"
            >
              Collect Sample
            </button>
          )}
          {r.status === 'sample_collected' && isLabTech && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); statusMut.mutate({ id: r._id, status: 'processing' }); }}
              className="text-xs bg-blue-100 text-blue-700 px-2.5 py-1 rounded-lg font-medium"
            >
              Start Processing
            </button>
          )}
          {(r.status === 'sample_collected' || r.status === 'processing') && isLabTech && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openResultsEditor(r);
              }}
              className="text-xs bg-green-100 text-green-700 px-2.5 py-1 rounded-lg font-medium"
            >
              Enter Results
            </button>
          )}
          {r.status === 'completed' && (
            <div className="flex gap-1">
              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  try {
                    const full = await api.get(`/lab/${r._id}`).then((res) => res.data.data);
                    setShowViewResult({ branding: brandingData, labTest: full });
                  } catch {
                    toast.error('Could not load report');
                  }
                }}
                className="text-xs bg-indigo-100 text-indigo-700 px-2.5 py-1 rounded-lg font-medium flex items-center gap-1"
              >
                <Eye size={11} /> View
              </button>
              {isLabTech && (
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    try {
                      const full = await api.get(`/lab/${r._id}`).then((res) => res.data.data);
                      openResultsEditor(full);
                    } catch {
                      toast.error('Could not load report');
                    }
                  }}
                  className="text-xs bg-amber-100 text-amber-800 px-2.5 py-1 rounded-lg font-medium flex items-center gap-1"
                >
                  <Pencil size={11} /> Edit
                </button>
              )}
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); handlePrint(r); }}
                className="text-xs bg-purple-100 text-purple-700 px-2.5 py-1 rounded-lg font-medium flex items-center gap-1"
              >
                <Printer size={11} /> Print
              </button>
            </div>
          )}
        </div>
      ),
    },
  ];

  const tableData = data?.data || [];

  const fmtMoney = (n) =>
    `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const billColumns = [
    {
      key: 'billNumber',
      header: 'Bill No',
      render: (r) => (
        <button
          type="button"
          className="font-mono font-semibold text-blue-700 dark:text-blue-400 hover:underline"
          onClick={() => handlePrintBill(r._id, r.billNumber)}
        >
          {r.billNumber || '—'}
        </button>
      ),
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (r) => (
        <div>
          <p className="font-medium text-gray-900 dark:text-white">{r.patient?.name || '—'}</p>
          <p className="text-xs text-gray-400">{r.patient?.patientId || ''}</p>
        </div>
      ),
    },
    {
      key: 'createdAt',
      header: 'Billed',
      render: (r) => (
        <div>
          <span className="text-xs text-gray-500">
            {r.createdAt ? new Date(r.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}
          </span>
          <ChangeBillDateButton bill={r} queryKeys={[['labBills']]} />
        </div>
      ),
    },
    {
      key: 'totalAmount',
      header: 'Amount',
      render: (r) => <span className="font-semibold">{fmtMoney(r.totalAmount)}</span>,
    },
    {
      key: 'paidAmount',
      header: 'Paid',
      render: (r) => fmtMoney(r.paidAmount),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <span className={r.status === 'paid' ? 'badge-green' : 'badge-yellow'}>{r.status || '—'}</span>,
    },
    {
      key: 'actions',
      header: '',
      render: (r) => (
        <button
          type="button"
          className="text-xs bg-purple-100 text-purple-700 px-2.5 py-1 rounded-lg font-medium flex items-center gap-1"
          onClick={() => handlePrintBill(r._id, r.billNumber)}
        >
          <Printer size={11} /> Print bill
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <WorkflowStrip flow="lab" current={tab === 'reports' || tab === 'daily' ? 'result' : 'order'} />
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Laboratory</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Lab-only patients: register the patient, create this order, then collect payment before sample.
            OP patients: collect consultation in OP Queue first, then order lab and collect a separate lab bill.
          </p>
        </div>
        {tab === 'orders' && canCreateOrders && (
          <button type="button" onClick={openNewOrder} className="btn-primary flex items-center gap-2">
            <Plus size={16} /> {modalMode === 'request' ? 'Request Lab' : 'New Lab Order'}
          </button>
        )}
      </div>

      <div className="flex gap-2 border-b border-gray-200 dark:border-gray-700">
        {[
          { id: 'orders', label: 'Lab Orders' },
          { id: 'bills', label: 'Lab Bills' },
          { id: 'reports', label: 'Lab Reports' },
          { id: 'daily', label: 'Day Report' },
        ].map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setPage(1);
              setSearchParams((prev) => {
                const p = new URLSearchParams(prev);
                p.set('tab', id);
                return p;
              });
            }}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === id ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {(tab === 'reports' || tab === 'bills') && (
        <div className="space-y-2">
          <LabDateRangeBar
            preset={reportPreset}
            onPreset={(id) => { setReportPreset(id); setPage(1); }}
            customFrom={reportFrom}
            customTo={reportTo}
            onCustom={(from, to) => {
              setReportFrom(from);
              setReportTo(to || from);
              setPage(1);
            }}
            search={reportSearch}
            onSearchChange={setReportSearch}
            onSearchSubmit={() => { setReportQ(reportSearch.trim()); setPage(1); }}
          />
          <p className="text-xs text-slate-500">
            {tab === 'reports'
              ? 'Result reports stored day-wise by the day the patient came. Open Yesterday to print that day’s reports.'
              : 'Lab invoices for the selected dates. Same today / yesterday / month / custom filter as Day Report.'}
          </p>
        </div>
      )}

      {tab === 'daily' && (
        <LabDayReport
          branding={brandingData}
          onOpenReport={async (row) => {
            try {
              const full = await api.get(`/lab/${row._id}`).then((res) => res.data.data);
              setShowViewResult({ branding: brandingData, labTest: full });
            } catch {
              toast.error('Could not load report');
            }
          }}
        />
      )}

      {tab === 'bills' && (
        <p className="text-xs text-slate-500">
          Lab invoices after you click <strong>Collect</strong> on an order (or Billing → Lab Billing → Create Bill).
          This is not the same as Lab Orders (tests) or Lab Reports (results).
        </p>
      )}

      {tab === 'orders' && (
        <>
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'reception', label: 'Reception / OP requests' },
              { id: 'lab_desk', label: 'Lab desk created' },
              { id: 'nurse_ip', label: 'Nurse Station / IP' },
            ].map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  setDesk(d.id);
                  setPage(1);
                  setSearchParams((prev) => {
                    const p = new URLSearchParams(prev);
                    p.set('desk', d.id);
                    p.set('tab', 'orders');
                    return p;
                  });
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  desk === d.id
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            Showing <strong>{ORDER_SOURCE_LABELS[desk] || desk}</strong>.
            {' '}When Lab Technician collects / processes / completes an order, the
            {' '}<strong>Lab status</strong> column updates on this desk in real time.
            {' '}Collect lab payment as soon as the order is created — do not wait for the report.
          </p>
          {isThangamHospital(user?.organization, brandingData) && (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setOrderQ(orderSearch.trim());
                setPage(1);
              }}
            >
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  className="input-field py-1.5 pl-8 text-sm w-64"
                  placeholder="Name, UHID, phone, or lab no"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                />
              </div>
              <button type="submit" className="btn-secondary text-xs py-1.5">Search</button>
              {orderQ && (
                <button
                  type="button"
                  className="text-xs text-slate-500 underline"
                  onClick={() => { setOrderSearch(''); setOrderQ(''); setPage(1); }}
                >
                  Clear
                </button>
              )}
            </form>
          )}
        </>
      )}

      {dashData && isLabTech && tab !== 'daily' && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "Today's Tests", value: dashData.todayTests, color: 'text-blue-600', bg: 'bg-blue-50' },
            { label: "Today's Amount", value: `₹${Number(dashData.todayAmount || 0).toLocaleString('en-IN')}`, color: 'text-emerald-600', bg: 'bg-emerald-50' },
            { label: 'Pending / Requested', value: dashData.pending, color: 'text-yellow-600', bg: 'bg-yellow-50' },
            { label: 'Completed Today', value: dashData.completed, color: 'text-green-600', bg: 'bg-green-50' },
          ].map((s) => (
            <div key={s.label} className={`kpi-card text-center ${s.bg} rounded-2xl p-4`}>
              <p className={`text-3xl font-bold ${s.color}`}>{s.value ?? '–'}</p>
              <p className="text-sm text-gray-500 mt-1">{s.label}</p>
            </div>
          ))}
        </div>
      )}

      {tab !== 'daily' && (
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700">
        {tab === 'bills' && !labBillsLoading && !(labBillsData?.data || []).length ? (
          <p className="p-8 text-sm text-slate-500 text-center">
            No lab bills yet. Open <strong>Lab Orders</strong>, click <strong>Collect</strong> on the order (green button),
            then return here. Creating only a lab order does not create a bill.
          </p>
        ) : tab === 'bills' ? (
          <DataTable
            columns={billColumns}
            data={labBillsData?.data || []}
            loading={labBillsLoading}
            page={page}
            pages={labBillsData?.pages || 1}
            onPageChange={setPage}
          />
        ) : (
          <DataTable
            columns={columns}
            data={tableData}
            loading={isLoading}
            page={page}
            pages={data?.pages || 1}
            onPageChange={setPage}
          />
        )}
      </div>
      )}

      <LabOrderCreateModal
        isOpen={showCreate}
        onClose={() => { setShowCreate(false); setAppendTo(null); setPrefillPatient(null); }}
        mode={appendTo ? (isLabTech ? 'full' : 'request') : modalMode}
        appendTo={appendTo}
        initialPatient={prefillPatient}
        initialOpId={prefillOp}
        orderSource={
          appendTo?.orderSource
          || (desk === 'nurse_ip' ? 'nurse_ip' : desk === 'lab_desk' ? 'lab_desk' : 'reception')
        }
        onCreated={(lab, meta) => {
          if (meta?.appended) return;
          if (!canBill || lab?.ipAdmission) return;
          setCollectLab(lab);
        }}
      />

      <LabCollectPaymentModal
        isOpen={!!collectLab}
        lab={collectLab}
        onClose={() => setCollectLab(null)}
      />

      <Modal
        isOpen={!!showResults}
        onClose={() => { setShowResults(null); resReset(); setResultFields([]); setReferringDoctorId(''); }}
        title={`${showResults?.status === 'completed' ? 'Edit Report' : 'Enter Results'} — ${showResults?.labNumber}`}
        size="2xl"
      >
        <form
          onSubmit={resSubmit((d) => {
            const results = selectedEnteredResults(resultFields);
            if (!results.length) {
              toast.error('Tick a parameter and enter a value to print');
              return;
            }
            resultsMut.mutate({
              id: showResults._id,
              wasCompleted: showResults.status === 'completed',
              data: {
                results,
                remarks: d.remarks,
                doctor: referringDoctorId || null,
                showReportEnteredTime,
                reportGeneratedAt: showReportEnteredTime && reportEnteredAt
                  ? new Date(reportEnteredAt).toISOString()
                  : undefined,
              },
            });
          })}
          className="p-6 space-y-4"
        >
          {showResults?.testProfile && (
            <div className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-3 py-1.5 rounded-lg inline-block">
              Profile: {showResults.testProfile}
            </div>
          )}
          <div>
            <label className="block text-sm font-semibold mb-1">Referring doctor</label>
            <select
              className="input-field"
              value={referringDoctorId}
              onChange={(e) => setReferringDoctorId(e.target.value)}
            >
              <option value="">Select doctor</option>
              {showResults?.doctor && referringDoctorId && !doctorsList.some((d) => asDoctorId(d) === referringDoctorId) && (
                <option value={asDoctorId(showResults.doctor)}>
                  {formatDoctorOption(showResults.doctor)}
                </option>
              )}
              {doctorsList.map((d) => (
                <option key={d._id} value={d._id}>{formatDoctorOption(d)}</option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 mt-1">
              Stored hospital doctors. This name prints as Referring Doctor on the report.
            </p>
          </div>
          <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={showReportEnteredTime}
              onChange={(e) => {
                const on = e.target.checked;
                setShowReportEnteredTime(on);
                if (on && !reportEnteredAt) setReportEnteredAt(toDatetimeLocal());
              }}
            />
            <span className="font-semibold text-slate-700">Show report entered time on print / preview</span>
            <input
              type="datetime-local"
              className="input-field ml-auto w-auto py-1 text-sm"
              disabled={!showReportEnteredTime}
              value={reportEnteredAt}
              onChange={(e) => setReportEnteredAt(e.target.value)}
            />
          </label>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">
              Tick a parameter, type the value. Only ticked + filled rows appear on preview and print.
            </p>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                className="text-[11px] font-semibold text-indigo-700"
                onClick={() => setResultFields((rows) => rows.map((row) => ({ ...row, included: true })))}
              >
                Tick all
              </button>
              <button
                type="button"
                className="text-[11px] font-semibold text-slate-500"
                onClick={() => setResultFields((rows) => rows.map((row) => ({ ...row, included: false })))}
              >
                Clear ticks
              </button>
            </div>
          </div>
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="grid grid-cols-12 gap-0 bg-gray-50 px-3 py-2.5 text-xs font-semibold text-gray-500">
              <span className="col-span-1">Use</span>
              <span className="col-span-3">Parameter</span>
              <span className="col-span-2">Result</span>
              <span className="col-span-2">Reference</span>
              <span className="col-span-2">Unit</span>
              <span className="col-span-2">Flag</span>
            </div>
            <div className="max-h-[32rem] overflow-y-auto">
              {!resultFields.length && (
                <p className="px-3 py-6 text-sm text-slate-500">No parameters on this order yet. Add one below.</p>
              )}
              {resultFields.map((r, i) => {
                const prev = resultFields[i - 1];
                const showHeading = !prev || prev.profileName !== r.profileName || prev.section !== r.section;
                const styleKey = flagStyleKey(r.flag);
                const styles = FLAG_STYLES[styleKey] || FLAG_STYLES.NA;
                const patientCtx = {
                  age: showResults?.patient?.age,
                  gender: showResults?.patient?.gender,
                };
                return (
                  <React.Fragment key={`${r.profileName}-${r.testName}-${i}`}>
                    {showHeading && (
                      <div className="px-3 py-2 bg-indigo-600 text-white text-xs font-bold uppercase tracking-wide sticky top-0 z-10">
                        {r.section || shortProfileName(r.profileName) || 'Tests'}
                        {r.profileName && r.profileName !== r.section && (
                          <span className="ml-2 font-medium normal-case opacity-90 tracking-normal">
                            — {r.profileName}
                          </span>
                        )}
                      </div>
                    )}
                    <div className={`grid grid-cols-12 border-t border-gray-100 items-center ${r.included ? styles.row || '' : 'opacity-60'}`}>
                      <div className="col-span-1 px-2 flex items-center justify-center border-r">
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={!!r.included}
                          onChange={(e) => patchResultField(i, { included: e.target.checked })}
                          aria-label={`Include ${r.testName || 'parameter'}`}
                        />
                      </div>
                      {r.custom ? (
                        <input
                          className="col-span-3 px-2 py-1.5 text-sm border-r outline-none font-medium"
                          value={r.testName}
                          placeholder="Parameter name"
                          onChange={(e) => patchResultField(i, { testName: e.target.value })}
                        />
                      ) : (
                        <div className="col-span-3 px-3 py-1.5 text-sm font-medium border-r">{r.testName}</div>
                      )}
                      <input
                        className={`col-span-2 px-2 py-1.5 text-sm border-r outline-none font-semibold ${styles.text || ''}`}
                        value={r.value}
                        placeholder="Value"
                        onChange={(e) => {
                          const newValue = e.target.value;
                          const analysis = autoAnalyze(newValue, r, patientCtx);
                          patchResultField(i, {
                            value: newValue,
                            included: hasResultValue(newValue) ? true : r.included,
                            flag: newValue === '' ? 'NA' : analysis.flag,
                          });
                        }}
                      />
                      <input
                        className="col-span-2 px-2 py-1.5 text-sm border-r outline-none"
                        value={r.normalRange}
                        placeholder="Range"
                        onChange={(e) => patchResultField(i, { normalRange: e.target.value, referenceRange: e.target.value })}
                      />
                      <input
                        className="col-span-2 px-2 py-1.5 text-sm border-r outline-none"
                        value={r.unit}
                        placeholder="Unit"
                        onChange={(e) => patchResultField(i, { unit: e.target.value })}
                      />
                      <div className="col-span-2 px-1 py-1.5 flex items-center justify-between gap-1">
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${styles.badge}`}>
                          {flagLabel(r.flag)}
                        </span>
                        {r.custom && (
                          <button
                            type="button"
                            className="text-slate-400 hover:text-red-600"
                            onClick={() => setResultFields((rows) => rows.filter((_, idx) => idx !== i))}
                            aria-label="Remove parameter"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
          <button
            type="button"
            className="text-sm font-semibold text-indigo-700 flex items-center gap-1"
            onClick={() => setResultFields((rows) => [...rows, emptyManualRow()])}
          >
            <Plus size={14} /> Add parameter
          </button>
          <div>
            <label className="block text-sm font-semibold mb-1">Remarks</label>
            <textarea {...resReg('remarks')} className="input-field" rows={2} />
          </div>
          <div className="flex gap-3 justify-end pt-4 border-t">
            <button type="button" onClick={() => setShowResults(null)} className="btn-secondary">Cancel</button>
            <button
              type="button"
              className="btn-secondary flex items-center gap-2"
              onClick={() => {
                const results = selectedEnteredResults(resultFields);
                if (!results.length) {
                  toast.error('Tick a parameter and enter a value to preview');
                  return;
                }
                setShowViewResult({
                  branding: brandingData,
                  labTest: {
                    ...showResults,
                    results,
                    remarks: getResValues('remarks') || showResults.remarks,
                    doctor: doctorsList.find((d) => asDoctorId(d) === referringDoctorId)
                      || (asDoctorId(showResults.doctor) === referringDoctorId ? showResults.doctor : null)
                      || (referringDoctorId ? { _id: referringDoctorId } : null),
                    reportGeneratedAt: showReportEnteredTime && reportEnteredAt
                      ? new Date(reportEnteredAt).toISOString()
                      : showResults.reportGeneratedAt,
                    showReportEnteredTime,
                    status: 'completed',
                  },
                });
              }}
            >
              <Eye size={15} /> Preview
            </button>
            <button type="submit" disabled={resultsMut.isPending} className="btn-primary flex items-center gap-2">
              <CheckCircle size={16} />
              {resultsMut.isPending
                ? 'Saving…'
                : (showResults?.status === 'completed' ? 'Update Report' : 'Save & Complete')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={!!showViewResult}
        onClose={() => setShowViewResult(null)}
        title={`Report — ${showViewResult?.labTest?.labNumber || ''}`}
        size="xl"
      >
        {showViewResult && (
          <div className="p-4 space-y-4">
            <div className="border rounded-xl overflow-auto max-h-[65vh] bg-white p-3">
              <LabReportTemplate branding={showViewResult.branding} labTest={showViewResult.labTest} />
            </div>
            <div className="flex gap-3 justify-end pt-2 border-t">
              <button type="button" onClick={() => setShowViewResult(null)} className="btn-secondary">Close</button>
              {isLabTech && showViewResult.labTest?._id && (
                <button
                  type="button"
                  className="btn-secondary flex items-center gap-2"
                  onClick={() => {
                    const labTest = showViewResult.labTest;
                    setShowViewResult(null);
                    openResultsEditor(labTest);
                  }}
                >
                  <Pencil size={15} /> Edit Report
                </button>
              )}
              <button type="button" onClick={() => handlePrint(showViewResult.labTest)} className="btn-primary flex items-center gap-2">
                <Printer size={15} /> Print Report
              </button>
            </div>
          </div>
        )}
      </Modal>

      {printData &&
        createPortal(
          <div className="lab-report-print-only">
            <LabReportTemplate branding={printData.branding} labTest={printData.labTest} forPrint />
          </div>,
          document.body,
        )}
    </div>
  );
}

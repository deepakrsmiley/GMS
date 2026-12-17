import React, { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { generateBarcodeSVG } from '../../utils/barcodeGenerator';
import { isMukilanClinic, isThangamHospital } from '../../utils/hospitalA';
import '../../styles/opPaperPrint.css';

/**
 * OPPaperTemplate — A4 OP consultation pad.
 * Header + patient + vitals only. The lower area stays blank for handwritten notes.
 * Consultation fees print on the reception receipt, not on this pad.
 * Thangam uses pre-printed letterhead: HMS header is omitted and that space is left blank.
 * Mukilan Clinic prints the same pad on landscape A5.
 */

function fmtDateTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  return `${date} ${time}`;
}

function formatAddress(address) {
  if (!address) return '';
  if (typeof address === 'string') return address;
  return [address.street, address.city, address.state, address.pincode].filter(Boolean).join(', ');
}

function formatConsultant(doctor) {
  if (!doctor?.name) return '';
  const name = doctor.name.replace(/^dr\.?\s*/i, '').toUpperCase();
  const spec = doctor.specialization ? `. ${doctor.specialization}` : '';
  return `DR.${name}${spec}`;
}

function formatToken(token) {
  if (token == null || token === '') return '';
  const n = Number(token);
  return Number.isFinite(n) ? String(n) : String(token);
}

function Field({ label, value, className = '' }) {
  return (
    <div className={`op-field ${className}`}>
      <span className="op-field-label">{label}</span>
      <span className="op-field-colon">:</span>
      <span className="op-field-value">{value || ''}</span>
    </div>
  );
}

function Vital({ label, value, unit }) {
  const text = value != null && value !== '' ? `${value}${unit ? unit : ''}` : '';
  return (
    <div className="op-vital">
      <span className="op-vital-label">{label}</span>
      <span className="op-vital-colon">:</span>
      <span className="op-vital-value">{text}</span>
    </div>
  );
}

export default function OPPaperTemplate({ branding, op }) {
  const organization = useSelector((s) => s.auth?.user?.organization);
  const letterhead = isThangamHospital(organization, branding);
  const a5Landscape = isMukilanClinic(organization, branding);
  const patient = op?.patient || {};
  const doctor = op?.doctor || {};
  const vitals = op?.vitals || {};
  const uhid = patient.patientId || '';

  const hospitalName = branding?.hospitalName || 'Hospital Name';
  const hospitalAddress = branding?.address || '';
  const hospitalPhone = branding?.phone || '';
  const logo = branding?.logo || '';

  const taglineLines = useMemo(() => {
    const raw =
      branding?.labReport?.hospitalSubtitle ||
      branding?.labReport?.hospitalTagline ||
      branding?.tagline ||
      '';
    return String(raw)
      .split(/\r?\n|\s*\|\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [branding]);

  const barcodeMarkup = useMemo(() => {
    if (!uhid) return null;
    const { svg, width, height } = generateBarcodeSVG(uhid, { barWidth: 1.2, height: 36 });
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={Math.min(width, 150)}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        className="op-barcode-svg"
        aria-label={uhid}
      >
        <g dangerouslySetInnerHTML={{ __html: svg }} />
      </svg>
    );
  }, [uhid]);

  const bmi = useMemo(() => {
    if (vitals.bmi != null && vitals.bmi !== '') return vitals.bmi;
    const w = Number(vitals.weight);
    const hCm = Number(vitals.height);
    if (!w || !hCm) return '';
    const hM = hCm / 100;
    return (w / (hM * hM)).toFixed(1);
  }, [vitals]);

  const ageGender =
    patient.age != null || patient.gender
      ? `${patient.age ?? ''}${patient.age != null && patient.gender ? ' / ' : ''}${(patient.gender || '').toUpperCase()}`
      : '';

  return (
    <div
      id="op-paper-print-root"
      className={`op-paper-root${letterhead ? ' op-paper-root--letterhead' : ''}${a5Landscape ? ' op-paper-root--a5-land' : ''}`}
    >
      <style>{`
        @page { size: ${a5Landscape ? 'A5 landscape' : 'A4 portrait'}; margin: ${a5Landscape ? '0' : letterhead ? '5mm 10mm 18mm 10mm' : '8mm 10mm'}; }
        @media print {
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #fff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body * { visibility: hidden !important; }
          #op-paper-print-root,
          #op-paper-print-root * {
            visibility: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #op-paper-print-root {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            right: 0 !important;
            width: ${a5Landscape ? '210mm' : '100%'} !important;
            height: ${a5Landscape ? '148mm' : 'auto'} !important;
            max-width: ${a5Landscape ? '210mm' : '100%'} !important;
            max-height: ${a5Landscape ? '148mm' : 'none'} !important;
            margin: 0 !important;
            padding: ${a5Landscape ? '5mm 7mm 4mm' : letterhead ? '0 8mm 4mm' : '6mm 8mm'} !important;
            background: #fff !important;
            box-shadow: none !important;
            display: ${a5Landscape ? 'flex' : 'block'} !important;
            flex-direction: column !important;
            z-index: 99999 !important;
            overflow: ${a5Landscape ? 'hidden' : 'visible'} !important;
          }
        }
      `}</style>

      {letterhead ? (
        <div className="op-letterhead-spacer" aria-hidden />
      ) : (
        <>
          <header className="op-header">
            <div className="op-header-top">
              {logo ? (
                <img src={logo} alt="" className="op-logo" />
              ) : (
                <div className="op-logo-fallback" aria-hidden>H</div>
              )}
              <div className="op-header-titles">
                <div className="op-hospital-name">{hospitalName}</div>
                {taglineLines.length > 0 && (
                  <div className="op-taglines">
                    {taglineLines.map((line) => (
                      <div key={line}>{line}</div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="op-header-rule" />
            <div className="op-header-contact">
              <span className="op-header-address">{hospitalAddress}</span>
              {hospitalPhone && <span className="op-header-phone">Ph : {hospitalPhone}</span>}
              {branding?.drugLicenseNumber && <span className="op-header-phone">DL No : {branding.drugLicenseNumber}</span>}
            </div>
          </header>
          <div className="op-rule" />
        </>
      )}

      <section className="op-patient">
        <div className="op-patient-grid">
          <div className="op-patient-left">
            <Field label="UHID" value={uhid} />
            <Field label="PATIENT NAME" value={(patient.name || '').toUpperCase()} />
            <Field label="CONSULTANT" value={formatConsultant(doctor)} />
            <Field label="ADDRESS" value={formatAddress(patient.address)} />
            <Field label="Ph" value={patient.phone || ''} />
          </div>
          <div className="op-patient-right">
            <div className="op-barcode-wrap">{barcodeMarkup}</div>
            <Field label="DATE" value={fmtDateTime(op?.tokenDate || op?.scheduledTime || op?.createdAt)} />
            <Field label="AGE/GENDER" value={ageGender} />
            <Field label="TOKEN" value={formatToken(op?.tokenNumber)} />
          </div>
        </div>
      </section>

      <div className="op-rule" />

      <section className="op-vitals">
        <Vital label="Temp" value={vitals.temperature} unit={vitals.temperature ? '°F' : ''} />
        <Vital label="Weight" value={vitals.weight} unit={vitals.weight ? 'kg' : ''} />
        <Vital label="SpO2" value={vitals.oxygenSaturation ?? vitals.spo2} unit={(vitals.oxygenSaturation ?? vitals.spo2) ? '%' : ''} />
        <Vital label="BMI" value={bmi} />
        <Vital label="PR" value={vitals.pulse} unit={vitals.pulse ? ' bpm' : ''} />
        <Vital label="BP" value={vitals.bloodPressure || vitals.bp} />
        <Vital label="RR" value={vitals.respiratoryRate ?? vitals.rr} />
      </section>

      <div className="op-rule" />

      <section className="op-clinical">
        <div className="op-clinical-blank" />
      </section>
      {letterhead && <div className="op-letterhead-footer-spacer" aria-hidden />}
    </div>
  );
}

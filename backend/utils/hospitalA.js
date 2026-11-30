const HOSPITAL_A_CODE = 'HOSP001';
const HOSPITAL_A_NAME_RX = /sanjeevi/i;
const HOSPITAL_B_CODE = 'HOSP002';
const HOSPITAL_B_NAME_RX = /srinivasa/i;
const PLATFORM_CODE = 'GMS';
const KIND_PLATFORM = 'platform';
const KIND_CLIENT = 'client';

const toId = (value) => {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};

const isPlatformOrg = (org) => {
  if (!org) return false;
  if (org.kind === KIND_PLATFORM) return true;
  return String(org.code || '').toUpperCase() === PLATFORM_CODE;
};

const isClientOrg = (org) => !!(org && !isPlatformOrg(org));

const METTALA_NAME_RX = /mettala/i;
const THANGAM_NAME_RX = /thangam/i;

const isThangamHospital = (org, brandingName = '') => {
  if (org && !isPlatformOrg(org)) {
    if (THANGAM_NAME_RX.test(String(org.name || ''))) return true;
    if (THANGAM_NAME_RX.test(String(org.code || ''))) return true;
  }
  return THANGAM_NAME_RX.test(String(brandingName || ''));
};

const isMettalaHospital = (org, brandingName = '') => {
  if (org && !isPlatformOrg(org)) {
    if (METTALA_NAME_RX.test(String(org.name || ''))) return true;
    if (METTALA_NAME_RX.test(String(org.code || ''))) return true;
  }
  return METTALA_NAME_RX.test(String(brandingName || ''));
};

const isSrinivasaHospital = (org) => {
  if (!org || isPlatformOrg(org)) return false;
  return String(org.code || '').toUpperCase() === HOSPITAL_B_CODE
    || HOSPITAL_B_NAME_RX.test(String(org.name || ''));
};

const clientOrgs = (orgs = []) => (Array.isArray(orgs) ? orgs : []).filter(isClientOrg);

const pickHospitalA = (orgs = []) => {
  const list = clientOrgs(orgs);
  if (!list.length) return null;
  const byCode = list.find((org) => String(org.code || '').toUpperCase() === HOSPITAL_A_CODE);
  if (byCode) return byCode;
  const byName = list.find((org) => HOSPITAL_A_NAME_RX.test(String(org.name || '')));
  if (byName) return byName;
  return [...list].sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0))[0] || null;
};

const isHospitalA = (org, orgs = []) => {
  if (!org) return false;
  const code = String(org.code || '').toUpperCase();
  if (code === HOSPITAL_A_CODE) return true;
  if (HOSPITAL_A_NAME_RX.test(String(org.name || ''))) return true;
  const hospitalA = pickHospitalA(orgs);
  return !!(hospitalA && toId(org._id || org) === toId(hospitalA._id));
};

const organizationSnapshot = (org) => {
  if (!org) return null;
  const { sanitizeEnabledModules } = require('../config/hospitalModules');
  return {
    _id: org._id,
    name: org.name,
    code: org.code,
    status: org.status,
    logo: org.logo || '',
    enabledModules: sanitizeEnabledModules(org.enabledModules),
    kind: isPlatformOrg(org) ? KIND_PLATFORM : KIND_CLIENT,
  };
};

module.exports = {
  HOSPITAL_A_CODE,
  HOSPITAL_A_NAME_RX,
  PLATFORM_CODE,
  KIND_PLATFORM,
  KIND_CLIENT,
  HOSPITAL_B_CODE,
  isPlatformOrg,
  isClientOrg,
  isSrinivasaHospital,
  isMettalaHospital,
  isThangamHospital,
  clientOrgs,
  pickHospitalA,
  isHospitalA,
  organizationSnapshot,
  toId,
};

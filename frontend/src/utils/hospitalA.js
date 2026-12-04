export const HOSPITAL_A_CODE = 'HOSP001';
export const HOSPITAL_B_CODE = 'HOSP002';
export const PLATFORM_CODE = 'GMS';

export const isPlatformOrg = (org) => {
  if (!org) return false;
  if (org.kind === 'platform') return true;
  return String(org.code || '').toUpperCase() === PLATFORM_CODE;
};

export const isClientOrg = (org) => !!(org && !isPlatformOrg(org));

export const isSriSanjeeviHospital = (org) => {
  if (!org || isPlatformOrg(org)) return false;
  return String(org.code || '').toUpperCase() === HOSPITAL_A_CODE
    || /sanjeevi/i.test(String(org.name || ''));
};

export const isSrinivasaHospital = (org) => {
  if (!org || isPlatformOrg(org)) return false;
  return String(org.code || '').toUpperCase() === HOSPITAL_B_CODE
    || /srinivasa/i.test(String(org.name || ''));
};

/** Day / month / year of birth, with age in years, months, and days. */
export const usesStructuredDob = (org, branding) => isThangamHospital(org, branding);

const THANGAM_NAME_RX = /thangam/i;
const METTALA_NAME_RX = /mettala/i;
const MUKILAN_NAME_RX = /mukilan/i;

/** Purchase invoice photo import is only for Mettala Medical Center. */
export const isMettalaHospital = (org, branding) => {
  if (org && !isPlatformOrg(org)) {
    if (METTALA_NAME_RX.test(String(org.name || ''))) return true;
    if (METTALA_NAME_RX.test(String(org.code || ''))) return true;
  }
  return METTALA_NAME_RX.test(String(branding?.hospitalName || ''));
};

/** Mukilan Clinic prints the OP pad on landscape A5. */
export const isMukilanClinic = (org, branding) => {
  if (org && !isPlatformOrg(org)) {
    if (MUKILAN_NAME_RX.test(String(org.name || ''))) return true;
    if (MUKILAN_NAME_RX.test(String(org.code || ''))) return true;
  }
  return MUKILAN_NAME_RX.test(String(branding?.hospitalName || ''));
};

/** Thangam prints OP pads onto pre-printed letterhead paper. */
export const isThangamHospital = (org, branding) => {
  if (org && !isPlatformOrg(org)) {
    if (THANGAM_NAME_RX.test(String(org.name || ''))) return true;
    if (THANGAM_NAME_RX.test(String(org.code || ''))) return true;
  }
  return THANGAM_NAME_RX.test(String(branding?.hospitalName || ''));
};

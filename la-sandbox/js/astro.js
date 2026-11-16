// Solar and lunar geometry for Los Angeles (NOAA low-accuracy formulas; good to a few arc-minutes for the sun).
import { GEO } from './config.js';

const RAD = Math.PI / 180;

export function dayOfYear(date) {
  const start = Date.UTC(date.getFullYear(), 0, 0);
  return Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86400000);
}

// US daylight saving: second Sunday of March to first Sunday of November.
export function isDST(date) {
  const y = date.getFullYear();
  const nthSunday = (month, n) => {
    const first = new Date(y, month, 1).getDay();
    return 1 + ((7 - first) % 7) + 7 * (n - 1);
  };
  const start = new Date(y, 2, nthSunday(2, 2)), end = new Date(y, 10, nthSunday(10, 1));
  const d = new Date(y, date.getMonth(), date.getDate());
  return d >= start && d < end;
}

function solarTerms(doy, hours) {
  const g = (2 * Math.PI / 365) * (doy - 1 + (hours - 12) / 24);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  return { eqTime, decl };
}

// Direction in scene axes (x east, y up, z south) from an hour angle and declination (radians).
function dirFromHourAngle(ha, decl) {
  const lat = GEO.LAT0 * RAD;
  const e = -Math.cos(decl) * Math.sin(ha);
  const n = Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(ha);
  const u = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
  return [e, u, -n];
}

// clockHours: local civil time (0..24). Returns sun direction, elevation/azimuth (deg) and the hour angle.
export function sunState(date, clockHours) {
  const doy = dayOfYear(date);
  const tz = GEO.TZ_STD + (isDST(date) ? 1 : 0);
  const { eqTime, decl } = solarTerms(doy, clockHours);
  const tst = clockHours * 60 + eqTime + 4 * GEO.LON0 - 60 * tz; // true solar time, minutes
  const ha = (tst / 4 - 180) * RAD;
  const dir = dirFromHourAngle(ha, decl);
  const elev = Math.asin(Math.max(-1, Math.min(1, dir[1]))) / RAD;
  const az = (Math.atan2(dir[0], -dir[2]) / RAD + 360) % 360; // clockwise from north
  return { dir, elev, az, ha, decl, eqTime, tz };
}

// Sunrise / sunset in local clock hours for the date (null in polar edge cases, which never occur here).
export function sunTimes(date) {
  const doy = dayOfYear(date);
  const tz = GEO.TZ_STD + (isDST(date) ? 1 : 0);
  const { eqTime, decl } = solarTerms(doy, 12);
  const lat = GEO.LAT0 * RAD;
  const at = (alt) => {
    const c = (Math.sin(alt * RAD) - Math.sin(lat) * Math.sin(decl)) / (Math.cos(lat) * Math.cos(decl));
    if (c < -1 || c > 1) return null;
    const h0 = Math.acos(c) / RAD;
    const noon = (720 - 4 * GEO.LON0 - eqTime) / 60 + tz;
    return [noon - h0 / 15, noon + h0 / 15];
  };
  const day = at(-0.833), civil = at(-6);
  const noon = (720 - 4 * GEO.LON0 - eqTime) / 60 + tz;
  return { sunrise: day && day[0], sunset: day && day[1], dawn: civil && civil[0], dusk: civil && civil[1], noon };
}

// Approximate moon: ecliptic longitude leads the sun by the phase angle; orbit inclination ignored (about 5 deg error).
export function moonState(date, clockHours, sun) {
  const utcMs = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) + (clockHours - sun.tz) * 3600000;
  const synodic = 29.530588853;
  const ref = Date.UTC(2000, 0, 6, 18, 14); // a new moon
  const age = (((utcMs - ref) / 86400000) % synodic + synodic) % synodic;
  const phase = age / synodic; // 0 new, 0.5 full
  const eps = 23.44 * RAD;
  const lamSun = Math.atan2(Math.sin(sun.decl) / Math.sin(eps), Math.sqrt(Math.max(0, 1 - (Math.sin(sun.decl) / Math.sin(eps)) ** 2)));
  // the sun's longitude is ambiguous from declination alone; resolve the quadrant from the day of year
  const doy = dayOfYear(date);
  const lamApprox = ((doy - 80) / 365.25) * 2 * Math.PI;
  const lamS = Math.atan2(Math.sin(lamApprox), Math.cos(lamApprox));
  const lamM = lamS + phase * 2 * Math.PI;
  const ra = (lam) => Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const declM = Math.asin(Math.sin(eps) * Math.sin(lamM));
  const haM = sun.ha + ra(lamS) - ra(lamM);
  const dir = dirFromHourAngle(haM, declM);
  const illum = 0.5 * (1 - Math.cos(phase * 2 * Math.PI));
  void lamSun;
  return { dir, phase, illum, elev: Math.asin(Math.max(-1, Math.min(1, dir[1]))) / RAD };
}

export function formatClock(hours) {
  let h = Math.floor(hours), m = Math.round((hours - h) * 60);
  if (m === 60) { h += 1; m = 0; }
  h = ((h % 24) + 24) % 24;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

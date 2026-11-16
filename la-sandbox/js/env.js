// Time of day -> sun/moon geometry -> every lighting uniform the shaders share.
import * as THREE from '../vendor/three.module.min.js';
import { sunState, moonState, sunTimes } from './astro.js';

// Sky palette keyed by solar elevation (degrees). Linear RGB radiance before exposure.
// [elev, zenith, horizon, sunward glow, halo, direct sun, sky exponent, haze density]
const KEYS = [
  [-18, [0.0026, 0.0040, 0.0100], [0.0075, 0.0095, 0.0200], [0.000, 0.000, 0.000], [0.00, 0.00, 0.00], [0.00, 0.00, 0.00], 2.2, 4.0e-5],
  [-12, [0.0040, 0.0068, 0.0180], [0.0180, 0.0230, 0.0480], [0.040, 0.016, 0.014], [0.00, 0.00, 0.00], [0.00, 0.00, 0.00], 2.4, 4.0e-5],
  [-6, [0.0120, 0.0240, 0.0760], [0.0600, 0.0700, 0.1400], [0.420, 0.150, 0.055], [0.05, 0.02, 0.01], [0.00, 0.00, 0.00], 2.8, 4.2e-5],
  [-2, [0.0340, 0.0740, 0.2200], [0.2000, 0.2000, 0.2900], [1.050, 0.400, 0.110], [0.45, 0.16, 0.04], [0.00, 0.00, 0.00], 3.2, 4.4e-5],
  [0, [0.0560, 0.1250, 0.3500], [0.3600, 0.3200, 0.3500], [1.500, 0.580, 0.150], [1.30, 0.48, 0.10], [0.50, 0.17, 0.04], 3.4, 4.6e-5],
  [3, [0.0800, 0.1850, 0.4900], [0.5200, 0.4800, 0.4800], [1.550, 0.780, 0.270], [2.20, 1.05, 0.34], [1.70, 0.92, 0.42], 3.6, 4.6e-5],
  [8, [0.0950, 0.2350, 0.6100], [0.6000, 0.6400, 0.7000], [1.050, 0.760, 0.450], [2.40, 1.70, 0.95], [2.70, 2.00, 1.30], 3.8, 4.2e-5],
  [20, [0.1050, 0.2650, 0.6900], [0.5900, 0.7100, 0.8500], [0.550, 0.550, 0.520], [2.20, 2.00, 1.60], [3.20, 2.85, 2.35], 4.0, 3.6e-5],
  [50, [0.1000, 0.2600, 0.7200], [0.5500, 0.6900, 0.8700], [0.350, 0.380, 0.400], [2.00, 1.95, 1.80], [3.45, 3.30, 3.05], 4.2, 3.2e-5],
  [90, [0.0950, 0.2500, 0.7200], [0.5400, 0.6800, 0.8700], [0.300, 0.330, 0.360], [2.00, 1.95, 1.85], [3.50, 3.40, 3.20], 4.2, 3.2e-5],
];

const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function palette(elev) {
  if (elev <= KEYS[0][0]) return KEYS[0];
  for (let i = 1; i < KEYS.length; i++) {
    if (elev <= KEYS[i][0]) {
      const a = KEYS[i - 1], b = KEYS[i], t = (elev - a[0]) / (b[0] - a[0]);
      return [elev, lerp3(a[1], b[1], t), lerp3(a[2], b[2], t), lerp3(a[3], b[3], t), lerp3(a[4], b[4], t), lerp3(a[5], b[5], t), lerp(a[6], b[6], t), lerp(a[7], b[7], t)];
    }
  }
  return KEYS[KEYS.length - 1];
}

export class Environment {
  constructor() {
    const v3 = () => ({ value: new THREE.Vector3() });
    this.uniforms = {
      uSunDir: v3(), uLightDir: v3(), uLightCol: v3(), uSkyZen: v3(), uSkyHor: v3(), uSunGlow: v3(), uSunHalo: v3(),
      uCityGlow: v3(), uGroundHaze: v3(), uAmbTop: v3(), uAmbBot: v3(),
      uFog: { value: new THREE.Vector4(5e-5, 1 / 1400, 4, 0) },
      uNight: { value: 0 }, uWinLit: { value: 0.5 }, uTime: { value: 0 },
      uShadowMap: { value: null }, uShadowMat: { value: new THREE.Matrix4() }, uShadowParams: { value: new THREE.Vector4(0, 1 / 2048, 0.0015, 1) },
      uZone: { value: new THREE.Vector4(0, 0, -1, -1) },
      uMoonDir: v3(), uMoonPhase: { value: 0.5 }, uSunDisk: v3(), uStarRot: { value: new THREE.Matrix3() }, uStars: { value: 0 },
    };
    this.date = new Date();
    this.hours = 14;
    this.haze = 1;          // user multiplier
    this.exposure = 1;
    this.sun = null; this.moon = null; this.times = sunTimes(this.date);
    this.lightDir = new THREE.Vector3(0, 1, 0);
    this.night = 0;
  }

  setDate(date) { this.date = date; this.times = sunTimes(date); }

  update(hours, timeSec) {
    this.hours = hours;
    const U = this.uniforms;
    const sun = sunState(this.date, hours), moon = moonState(this.date, hours, sun);
    this.sun = sun; this.moon = moon;
    const p = palette(sun.elev);
    let zen = p[1], hor = p[2];
    const glow = p[3], halo = p[4], direct = p[5];
    // moonlight lifts the night sky a little and provides a faint key light
    const moonUp = smooth(-2, 12, moon.elev) * moon.illum;
    const nightness = 1 - smooth(-10, -1, sun.elev);
    const mAdd = [0.0035 * moonUp * nightness, 0.0055 * moonUp * nightness, 0.011 * moonUp * nightness];
    zen = [zen[0] + mAdd[0], zen[1] + mAdd[1], zen[2] + mAdd[2]];
    hor = [hor[0] + mAdd[0] * 1.6, hor[1] + mAdd[1] * 1.6, hor[2] + mAdd[2] * 1.6];
    U.uSunDir.value.set(sun.dir[0], sun.dir[1], sun.dir[2]).normalize();
    U.uMoonDir.value.set(moon.dir[0], moon.dir[1], moon.dir[2]).normalize();
    U.uMoonPhase.value = moon.phase;
    U.uSkyZen.value.fromArray(zen); U.uSkyHor.value.fromArray(hor);
    U.uSunGlow.value.fromArray(glow); U.uSunHalo.value.fromArray(halo);
    // artificial lighting ramps in through dusk
    const night = 1 - smooth(-5.5, 2.5, sun.elev);
    this.night = night;
    U.uNight.value = night;
    U.uCityGlow.value.set(0.055, 0.036, 0.020).multiplyScalar(night * night);
    // lit windows: busy in the evening, sparse in the small hours
    const since = (hours - 18 + 24) % 24;            // hours after 18:00
    const late = smooth(1.5, 8.5, since);             // 19:30 -> 02:30
    U.uWinLit.value = (lerp(0.32, 0.08, late) + 0.07 * smooth(10.5, 12.5, since)) * night;
    // key light
    const sunW = smooth(-1.5, 1.0, sun.elev);
    if (sunW > 0.001) {
      this.lightDir.copy(U.uSunDir.value);
      U.uLightCol.value.set(direct[0] * 0.74, direct[1] * 0.74, direct[2] * 0.74);
    } else {
      this.lightDir.copy(U.uMoonDir.value);
      const k = moonUp * (1 - smooth(-9, -2, sun.elev));
      U.uLightCol.value.set(0.050 * k, 0.068 * k, 0.110 * k);
    }
    U.uLightDir.value.copy(this.lightDir);
    // hemisphere ambient from the sky itself
    U.uAmbTop.value.set(zen[0] * 0.46 + hor[0] * 0.30, zen[1] * 0.46 + hor[1] * 0.30, zen[2] * 0.46 + hor[2] * 0.30);
    U.uAmbBot.value.set(hor[0] * 0.13 + direct[0] * 0.030, hor[1] * 0.13 + direct[1] * 0.027, hor[2] * 0.12 + direct[2] * 0.022);
    // a floor so unlit terrain stays readable at night
    U.uAmbTop.value.x += 0.0045 * night; U.uAmbTop.value.y += 0.006 * night; U.uAmbTop.value.z += 0.0105 * night;
    U.uAmbBot.value.x += 0.004 * night; U.uAmbBot.value.y += 0.0042 * night; U.uAmbBot.value.z += 0.006 * night;
    U.uGroundHaze.value.set(hor[0] * 0.55 + 0.004, hor[1] * 0.6 + 0.006, hor[2] * 0.7 + 0.01);
    U.uFog.value.set(p[7] * this.haze, 1 / 1500, p[6], 0);
    U.uSunDisk.value.set(direct[0], direct[1], direct[2]).multiplyScalar(60).addScalar(sun.elev > -1.2 ? 2.0 : 0);
    if (sun.elev < -1.2) U.uSunDisk.value.set(0, 0, 0);
    U.uStars.value = 1 - smooth(-14, -4, sun.elev);
    // the star field turns about the celestial pole with sidereal time
    const lst = (hours / 24 + (this.date.getMonth() * 30.4 + this.date.getDate()) / 365.25) * Math.PI * 2;
    const lat = 34.05 * Math.PI / 180;
    const axis = new THREE.Vector3(0, Math.sin(lat), -Math.cos(lat));
    U.uStarRot.value.setFromMatrix4(new THREE.Matrix4().makeRotationAxis(axis, -lst));
    U.uTime.value = timeSec;
    this.exposure = lerp(0.74, 1.45, night);
  }
}

// CSS colour of the sky at a given clock time (used to paint the time slider).
export function skySwatch(date, hours) {
  const p = palette(sunState(date, hours).elev);
  const out = [0, 1, 2].map((i) => {
    const c = p[1][i] * 0.5 + p[2][i] * 0.5 + p[3][i] * 0.22;
    return Math.round(255 * Math.pow(c / (c + 0.2), 1 / 2.2));
  });
  return `rgb(${out[0]},${out[1]},${out[2]})`;
}

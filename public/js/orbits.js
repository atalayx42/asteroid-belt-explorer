const DEG = Math.PI / 180;
export const AU = 22;

export function solveKepler(meanAnomaly, eccentricity) {
  let M = meanAnomaly % (Math.PI * 2);
  if (M > Math.PI) M -= Math.PI * 2;
  if (M < -Math.PI) M += Math.PI * 2;
  let E = eccentricity < 0.8 ? M : Math.PI;
  for (let i = 0; i < 14; i += 1) {
    const dE = (E - eccentricity * Math.sin(E) - M) / (1 - eccentricity * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-10) break;
  }
  return E;
}

export function keplerPosition(elements, jd) {
  const a = elements.a;
  const e = elements.e;
  const i = elements.i * DEG;
  const om = elements.om * DEG;
  const w = elements.w * DEG;
  const n = (elements.n || 0.9856076686 / Math.pow(a, 1.5)) * DEG;
  const epochJd = elements.epochJd || 2458600.5;
  const M = elements.M * DEG + n * (jd - epochJd);
  const E = solveKepler(M, e);
  const xv = a * (Math.cos(E) - e);
  const yv = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E);
  return rotateOrbital(xv, yv, i, om, w);
}

export function rotateOrbital(xv, yv, i, om, w) {
  const cosw = Math.cos(w);
  const sinw = Math.sin(w);
  const cosi = Math.cos(i);
  const sini = Math.sin(i);
  const cosO = Math.cos(om);
  const sinO = Math.sin(om);
  const x1 = xv * cosw - yv * sinw;
  const y1 = xv * sinw + yv * cosw;
  const x = x1 * cosO - y1 * cosi * sinO;
  const y = x1 * sinO + y1 * cosi * cosO;
  const z = y1 * sini;
  return { x: x * AU, y: z * AU, z: y * AU };
}

export function orbitPoints(elements, samples = 256) {
  const a = elements.a;
  const e = elements.e;
  const i = elements.i * DEG;
  const om = elements.om * DEG;
  const w = elements.w * DEG;
  const points = [];
  for (let s = 0; s <= samples; s += 1) {
    const E = (s / samples) * Math.PI * 2;
    const xv = a * (Math.cos(E) - e);
    const yv = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E);
    points.push(rotateOrbital(xv, yv, i, om, w));
  }
  return points;
}

export function julianDate(date = new Date()) {
  return date.getTime() / 86400000 + 2440587.5;
}

export function formatJd(jd) {
  const date = new Date((jd - 2440587.5) * 86400000);
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function estimateDiameterKm(H, albedo = 0.15) {
  if (H === null || H === undefined || !Number.isFinite(H)) return null;
  return (1329 / Math.sqrt(albedo)) * Math.pow(10, -H / 5);
}

export function estimateDeltaV(elements) {
  const a = elements.a;
  const e = elements.e || 0;
  const i = (elements.i || 0) * DEG;
  const rEarth = 1;
  const rTarget = a;
  const aTransfer = (rEarth + rTarget) / 2;
  const vEarth = 29.784;
  const vDep = vEarth * Math.sqrt(2 / rEarth - 1 / aTransfer);
  const dvDep = Math.abs(vDep - vEarth);
  const vArr = vEarth * Math.sqrt(2 / rTarget - 1 / aTransfer);
  const vTarget = vEarth * Math.sqrt((1 + e) / Math.max(0.2, a * (1 - e)));
  const dvArr = Math.abs(vTarget - vArr);
  const dvInc = 2 * vEarth * Math.sin(i / 2) * 0.55;
  return Math.max(3.5, dvDep + dvArr + dvInc + e * 2.4);
}

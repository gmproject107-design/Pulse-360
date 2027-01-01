import type { ConfidenceInterval } from '../shared/types.ts';

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

export function sampleVariance(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const m = mean(values);
  let sumSq = 0;
  for (const v of values) {
    const diff = v - m;
    sumSq += diff * diff;
  }
  return sumSq / (n - 1);
}

/**
 * Approximation of two-tailed Student's t critical value for 95% CI (alpha = 0.05).
 */
export function tCritical95(df: number): number {
  if (df <= 1) return 12.706;
  const table: Record<number, number> = {
    2: 4.303,
    3: 3.182,
    4: 2.776,
    5: 2.571,
    6: 2.447,
    7: 2.365,
    8: 2.306,
    9: 2.262,
    10: 2.228,
    11: 2.201,
    12: 2.179,
    13: 2.16,
    14: 2.145,
    15: 2.131,
    16: 2.12,
    17: 2.11,
    18: 2.101,
    19: 2.093,
    20: 2.086,
    25: 2.06,
    30: 2.042,
    40: 2.021,
    60: 2.0,
    120: 1.98,
  };
  const rounded = Math.round(df);
  if (table[rounded]) return table[rounded];
  // Cornish-Fisher approximation for df > 20
  return 1.95996 + 2.372 / df + 2.822 / (df * df);
}

export function confidenceInterval95(values: number[]): ConfidenceInterval {
  const n = values.length;
  if (n === 0) {
    return { mean: 0, lower: 0, upper: 0, sd: 0, se: 0, n: 0 };
  }
  const m = mean(values);
  if (n === 1) {
    return {
      mean: round2(m),
      lower: round2(m),
      upper: round2(m),
      sd: 0,
      se: 0,
      n: 1,
    };
  }
  const variance = sampleVariance(values);
  const sd = Math.sqrt(variance);
  const se = sd / Math.sqrt(n);
  const tCrit = tCritical95(n - 1);
  const margin = tCrit * se;
  return {
    mean: round2(m),
    lower: round2(m - margin),
    upper: round2(m + margin),
    sd: round2(sd),
    se: round3(se),
    n,
  };
}

// --- Regularized incomplete beta function for exact Welch t-test p-value ---
function logGamma(z: number): number {
  const cof = [
    76.18009172947146,
    -86.50532032941677,
    24.01409824083091,
    -1.231739572450155,
    0.1208650973866179e-2,
    -0.5395239384953e-5,
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) {
    y += 1;
    ser += cof[j] / y;
  }
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 200;
  const EPS = 3e-14;
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function betaIncomplete(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) -
      logGamma(a) -
      logGamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

export interface WelchTTestResult {
  meanA: number;
  meanB: number;
  delta: number;
  tStat: number;
  df: number;
  pValue: number;
  significant: boolean;
  material: boolean;
}

/**
 * Computes two-sample Welch's t-test (unequal variances) comparing Group B
 * (current) against Group A (baseline): delta = meanB - meanA.
 * Materiality requires |delta| >= 0.3 AND p < 0.05.
 */
export function welchTTest(groupA: number[], groupB: number[]): WelchTTestResult {
  const n1 = groupA.length;
  const n2 = groupB.length;
  const m1 = mean(groupA);
  const m2 = mean(groupB);
  const delta = round3(m2 - m1);

  if (n1 < 2 || n2 < 2) {
    return {
      meanA: round2(m1),
      meanB: round2(m2),
      delta,
      tStat: 0,
      df: 0,
      pValue: 1,
      significant: false,
      material: false,
    };
  }

  const v1 = sampleVariance(groupA);
  const v2 = sampleVariance(groupB);
  const se1 = v1 / n1;
  const se2 = v2 / n2;
  const seSum = se1 + se2;

  if (seSum === 0) {
    const pValue = m1 === m2 ? 1 : 0;
    return {
      meanA: round2(m1),
      meanB: round2(m2),
      delta,
      tStat: m1 === m2 ? 0 : (m2 - m1) * 1e6,
      df: n1 + n2 - 2,
      pValue,
      significant: pValue < 0.05,
      material: Math.abs(delta) >= 0.3 && pValue < 0.05,
    };
  }

  const tStat = (m2 - m1) / Math.sqrt(seSum);
  const df =
    (seSum * seSum) /
    ((se1 * se1) / (n1 - 1) + (se2 * se2) / (n2 - 1));
  const x = df / (df + tStat * tStat);
  const pValue = betaIncomplete(df / 2, 0.5, x);

  return {
    meanA: round2(m1),
    meanB: round2(m2),
    delta,
    tStat: round3(tStat),
    df: round2(df),
    pValue: Number(pValue.toFixed(4)),
    significant: pValue < 0.05,
    material: Math.abs(delta) >= 0.3 && pValue < 0.05,
  };
}

export function pearsonCorrelation(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 3) return 0;
  const mx = mean(x.slice(0, n));
  const my = mean(y.slice(0, n));
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  if (den === 0) return 0;
  return round3(num / den);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

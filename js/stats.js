/* Streamflow Lab — calculation engine.
   Pure functions only (no page code), so every method can be tested on its own.
   Definitions follow Addor et al. (2018, CAMELS), Sawicz et al. (2011), Ladson et al. (2013),
   Eckhardt (2005), Brutsaert and Nieber (1977), Hosking and Wallis (1997) and Bulletin 17B. */
(function (root) {
  'use strict';
  const SF = {};
  const DAY = 86400000;
  const ok = v => typeof v === 'number' && Number.isFinite(v);
  SF.ok = ok;

  /* ---------------- basic statistics ---------------- */
  SF.finite = a => { const o = []; for (const v of a) if (ok(v)) o.push(v); return o; };
  SF.sum = a => { let s = 0; for (const v of a) if (ok(v)) s += v; return s; };
  SF.mean = a => { let s = 0, n = 0; for (const v of a) if (ok(v)) { s += v; n++; } return n ? s / n : NaN; };
  SF.std = a => {
    const f = SF.finite(a), n = f.length; if (n < 2) return NaN;
    const m = SF.mean(f); let s = 0; for (const v of f) s += (v - m) ** 2; return Math.sqrt(s / (n - 1));
  };
  SF.skew = a => {
    const f = SF.finite(a), n = f.length; if (n < 3) return NaN;
    const m = SF.mean(f), s = SF.std(f); if (!(s > 0)) return 0;
    let t = 0; for (const v of f) t += ((v - m) / s) ** 3; return n / ((n - 1) * (n - 2)) * t;
  };
  SF.sortedAsc = a => SF.finite(a).sort((x, y) => x - y);
  SF.quantileSorted = (s, p) => {
    const n = s.length; if (!n) return NaN; if (n === 1) return s[0];
    const h = (n - 1) * p, lo = Math.floor(h), hi = Math.ceil(h);
    return s[lo] + (h - lo) * (s[hi] - s[lo]);
  };
  SF.quantile = (a, p) => SF.quantileSorted(SF.sortedAsc(a), p);
  SF.median = a => SF.quantile(a, 0.5);

  /* seeded random numbers, so bootstrap results are the same every time */
  SF.rng = seed => {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  };

  /* normal distribution */
  SF.normCdf = z => {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989422804014327 * Math.exp(-z * z / 2);
    const p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? 1 - p : p;
  };
  SF.normInv = p => {
    if (p <= 0) return -Infinity; if (p >= 1) return Infinity;
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    const pl = 0.02425;
    if (p < pl) {
      const q = Math.sqrt(-2 * Math.log(p));
      return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if (p <= 1 - pl) {
      const q = p - 0.5, r = q * q;
      return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    }
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  };
  /* gamma function (Lanczos) */
  SF.gamma = z => {
    if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * SF.gamma(1 - z));
    z -= 1;
    const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
      12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    let x = c[0]; for (let i = 1; i < 9; i++) x += c[i] / (z + i);
    const t = z + 7.5;
    return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
  };

  /* ---------------- dates ---------------- */
  SF.DAY = DAY;
  SF.fmtDay = d => new Date(d * DAY).toISOString().slice(0, 10);
  SF.dayFromYMD = (y, m, d) => {
    if (!(y >= 1800 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const t = Date.UTC(y, m - 1, d), dt = new Date(t);
    if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return Math.round(t / DAY);
  };
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const fixYear = y => (y < 100 ? (y <= 40 ? 2000 + y : 1900 + y) : y);

  /* Reads a whole date column. order: 'auto', 'dmy', 'mdy' or 'ymd'.
     Numbers between 60 and 200000 are read as Excel date serials. */
  SF.parseDateColumn = (vals, order = 'auto') => {
    const items = vals.map(v => {
      if (v === null || v === undefined || v === '') return null;
      if (typeof v === 'number') return (v > 59 && v < 200000) ? { day: Math.floor(v) - 25569 } : null;
      const s = String(v).trim().split(/[T ]/)[0];
      if (/^\d{8}$/.test(s)) return { y: +s.slice(0, 4), m: +s.slice(4, 6), d: +s.slice(6, 8) };
      if (/^\d{5}(\.\d+)?$/.test(s)) return { day: Math.floor(+s) - 25569 };
      const p = s.split(/[-\/.]/);
      if (p.length !== 3) return null;
      if (/^\d{4}$/.test(p[0])) {
        const mo = MONTHS[p[1].toLowerCase()] || +p[1];
        return { y: +p[0], m: mo, d: +p[2] };
      }
      const mb = MONTHS[p[1].toLowerCase()], ma = MONTHS[p[0].toLowerCase()];
      if (mb) return { y: fixYear(+p[2]), m: mb, d: +p[0] };
      if (ma) return { y: fixYear(+p[2]), m: ma, d: +p[1] };
      if (!/^\d+$/.test(p[0]) || !/^\d+$/.test(p[1]) || !/^\d+$/.test(p[2])) return null;
      return { a: +p[0], b: +p[1], y: fixYear(+p[2]) };
    });
    let used = order;
    if (order === 'auto') {
      used = 'dmy';
      if (items.some(it => it && it.a !== undefined && it.a > 12)) used = 'dmy';
      else if (items.some(it => it && it.b !== undefined && it.b > 12)) used = 'mdy';
    }
    let bad = 0;
    const days = items.map(it => {
      if (!it) { bad++; return null; }
      if (it.day !== undefined) return it.day;
      let r;
      if (it.a !== undefined) r = used === 'mdy' ? SF.dayFromYMD(it.y, it.a, it.b) : SF.dayFromYMD(it.y, it.b, it.a);
      else r = SF.dayFromYMD(it.y, it.m, it.d);
      if (r === null) bad++;
      return r;
    });
    return { days, order: used, bad };
  };

  SF.toNumber = (v, missingCodes) => {
    let x;
    if (typeof v === 'number') x = v;
    else if (v === null || v === undefined) return NaN;
    else {
      const s = String(v).trim().replace(/,/g, '');
      if (s === '') return NaN;
      x = Number(s);
    }
    if (!ok(x)) return NaN;
    if (missingCodes && missingCodes.includes(x)) return NaN;
    return x;
  };

  /* Puts the values on a continuous daily calendar (missing days become empty).
     Repeated dates are averaged. */
  SF.buildSeries = (days, flows, rains, missingCodes) => {
    const map = new Map(); let mn = Infinity, mx = -Infinity, dup = 0, noDate = 0;
    for (let i = 0; i < days.length; i++) {
      const d = days[i];
      if (d === null || d === undefined) { noDate++; continue; }
      const q = SF.toNumber(flows[i], missingCodes);
      const p = rains ? SF.toNumber(rains[i], missingCodes) : NaN;
      let e = map.get(d);
      if (e) dup++; else { e = { qs: 0, qn: 0, ps: 0, pn: 0 }; map.set(d, e); }
      if (ok(q)) { e.qs += q; e.qn++; }
      if (ok(p)) { e.ps += p; e.pn++; }
      if (d < mn) mn = d; if (d > mx) mx = d;
    }
    if (!map.size) return null;
    const n = mx - mn + 1;
    const qRaw = new Array(n).fill(NaN), p = rains ? new Array(n).fill(NaN) : null;
    for (const [d, e] of map) {
      const i = d - mn;
      if (e.qn) qRaw[i] = e.qs / e.qn;
      if (p && e.pn) p[i] = e.ps / e.pn;
    }
    const year = new Int16Array(n), month = new Int8Array(n), dom = new Int8Array(n), doy = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      const dt = new Date((mn + i) * DAY);
      year[i] = dt.getUTCFullYear(); month[i] = dt.getUTCMonth() + 1; dom[i] = dt.getUTCDate();
      doy[i] = Math.round((Date.UTC(year[i], month[i] - 1, dom[i]) - Date.UTC(year[i], 0, 1)) / DAY) + 1;
    }
    return { day0: mn, n, qRaw, q: qRaw.slice(), p, year, month, dom, doy, duplicates: dup, noDate };
  };

  /* negative values become missing (as in CAMELS) */
  SF.cleanSeries = (s, negativeAsMissing = true) => {
    s.q = s.qRaw.map(v => (ok(v) && (v >= 0 || !negativeAsMissing)) ? v : NaN);
    if (s.p) s.p = s.p.map(v => (ok(v) && v >= 0) ? v : NaN);
    return s;
  };

  /* Water year label. startMonth 6 = June–May (Indian practice), 1 = calendar year. */
  SF.yearLabel = (y, startMonth) => startMonth === 1 ? String(y) : `${y}-${String((y + 1) % 100).padStart(2, '0')}`;

  /* Splits the record into years. A year is usable if it is complete in time and
     has at least minValidFraction of its days with data. */
  SF.years = (s, startMonth = 6, minValidFraction = 0.9) => {
    const out = []; let cur = null;
    for (let i = 0; i < s.n; i++) {
      const y = s.month[i] >= startMonth ? s.year[i] : s.year[i] - 1;
      if (!cur || cur.year !== y) {
        if (cur) { cur.i1 = i; out.push(cur); }
        cur = { year: y, label: SF.yearLabel(y, startMonth), i0: i, i1: i, valid: 0 };
      }
      if (ok(s.q[i])) cur.valid++;
    }
    if (cur) { cur.i1 = s.n; out.push(cur); }
    for (const g of out) {
      const len = Math.round((Date.UTC(g.year + 1, startMonth - 1, 1) - Date.UTC(g.year, startMonth - 1, 1)) / DAY);
      g.total = len; g.days = g.i1 - g.i0;
      g.usable = g.valid >= minValidFraction * len;
    }
    return out;
  };

  /* stretches of days that all have data */
  SF.segments = (q, minLen = 1) => {
    const out = []; let i = 0;
    while (i < q.length) {
      if (!ok(q[i])) { i++; continue; }
      let j = i; while (j < q.length && ok(q[j])) j++;
      if (j - i >= minLen) out.push({ i0: i, i1: j });
      i = j;
    }
    return out;
  };

  /* ---------------- quality check ---------------- */
  SF.qualityCheck = (s, opt = {}) => {
    const flatMin = opt.flatMin || 10;
    const n = s.n, q = s.q;
    let valid = 0, neg = 0, zero = 0;
    for (let i = 0; i < n; i++) {
      if (ok(s.qRaw[i]) && s.qRaw[i] < 0) neg++;
      if (ok(q[i])) { valid++; if (q[i] === 0) zero++; }
    }
    const gaps = []; let i = 0;
    while (i < n) {
      if (ok(q[i])) { i++; continue; }
      let j = i; while (j < n && !ok(q[j])) j++;
      gaps.push({ start: s.day0 + i, end: s.day0 + j - 1, days: j - i }); i = j;
    }
    const flats = []; i = 0;
    while (i < n) {
      if (!ok(q[i]) || q[i] === 0) { i++; continue; }
      let j = i + 1; while (j < n && q[j] === q[i]) j++;
      if (j - i >= flatMin) flats.push({ start: s.day0 + i, end: s.day0 + j - 1, days: j - i, value: q[i] });
      i = j;
    }
    const sorted = SF.sortedAsc(q);
    const q99 = SF.quantileSorted(sorted, 0.99);
    const spikes = [];
    for (let t = 1; t < n - 1; t++) {
      const a = q[t - 1], b = q[t], c = q[t + 1];
      if (ok(a) && ok(b) && ok(c) && b > q99 && b > 5 * Math.max(a, 1e-9) && b > 5 * Math.max(c, 1e-9))
        spikes.push({ day: s.day0 + t, value: b, before: a, after: c });
    }
    return {
      start: s.day0, end: s.day0 + n - 1, total: n, valid, missing: n - valid,
      missingPct: 100 * (n - valid) / n, negatives: neg, zeros: zero, gaps, flats, spikes,
      longestGap: gaps.reduce((m, g) => (g.days > (m ? m.days : 0) ? g : m), null),
      duplicates: s.duplicates, noDate: s.noDate
    };
  };

  /* ---------------- flow duration curve ---------------- */
  SF.fdc = (q, maxPoints = 1500) => {
    const desc = SF.finite(q).sort((a, b) => b - a), n = desc.length;
    const step = Math.max(1, Math.floor(n / maxPoints));
    const ex = [], val = [];
    for (let i = 0; i < n; i += step) { ex.push(100 * (i + 1) / (n + 1)); val.push(desc[i]); }
    if (n && (n - 1) % step) { ex.push(100 * n / (n + 1)); val.push(desc[n - 1]); }
    return { exceedance: ex, flow: val, n };
  };
  /* flow exceeded x percent of the time */
  SF.flowExceeded = (sortedAsc, x) => SF.quantileSorted(sortedAsc, 1 - x / 100);
  SF.fdcSlope = sortedAsc => {
    const q33 = SF.flowExceeded(sortedAsc, 33), q66 = SF.flowExceeded(sortedAsc, 66);
    return (q33 > 0 && q66 > 0) ? (Math.log(q33) - Math.log(q66)) / (0.66 - 0.33) : NaN;
  };

  /* ---------------- baseflow separation ---------------- */
  function lyneHollickSeg(x, alpha, passes) {
    let b = x.slice();
    for (let p = 0; p < passes; p++) {
      const fwd = p % 2 === 0;
      const v = fwd ? b : b.slice().reverse();
      const out = v.slice(); let f = 0;
      for (let t = 1; t < v.length; t++) {
        f = alpha * f + (1 + alpha) / 2 * (v[t] - v[t - 1]);
        f = Math.max(f, 0);
        out[t] = Math.min(Math.max(v[t] - f, 0), v[t]);
      }
      b = fwd ? out : out.reverse();
    }
    return b.map((v, i) => Math.min(v, x[i]));
  }
  function eckhardtSeg(x, alpha, bfiMax) {
    const b = new Array(x.length); b[0] = x[0] * bfiMax;
    for (let t = 1; t < x.length; t++)
      b[t] = Math.min(((1 - bfiMax) * alpha * b[t - 1] + (1 - alpha) * bfiMax * x[t]) / (1 - alpha * bfiMax), x[t]);
    return b;
  }
  function ukihSeg(x) {
    const n = x.length, nb = Math.floor(n / 5), mins = [], idx = [];
    for (let k = 0; k < nb; k++) {
      let mi = Infinity, ii = -1;
      for (let t = k * 5; t < k * 5 + 5; t++) if (x[t] < mi) { mi = x[t]; ii = t; }
      mins.push(mi); idx.push(ii);
    }
    const tp = [];
    for (let k = 1; k < nb - 1; k++) if (0.9 * mins[k] <= mins[k - 1] && 0.9 * mins[k] <= mins[k + 1]) tp.push(idx[k]);
    const b = new Array(n).fill(NaN);
    for (let k = 0; k < tp.length - 1; k++) {
      const a = tp[k], c = tp[k + 1];
      for (let t = a; t <= c; t++) b[t] = Math.min(x[a] + (x[c] - x[a]) * (t - a) / (c - a), x[t]);
    }
    return b;
  }
  /* Runs a filter on every gap-free stretch of at least minLen days. */
  SF.baseflow = (q, method, opt = {}) => {
    const out = new Array(q.length).fill(NaN);
    for (const sg of SF.segments(q, opt.minLen || 30)) {
      const x = q.slice(sg.i0, sg.i1);
      let b;
      if (method === 'lh') b = lyneHollickSeg(x, opt.alpha ?? 0.925, opt.passes ?? 3);
      else if (method === 'eckhardt') b = eckhardtSeg(x, opt.alpha ?? 0.98, opt.bfiMax ?? 0.8);
      else b = ukihSeg(x);
      for (let i = 0; i < b.length; i++) out[sg.i0 + i] = b[i];
    }
    return out;
  };
  SF.bfi = (q, b) => {
    let sb = 0, sq = 0;
    for (let i = 0; i < q.length; i++) if (ok(q[i]) && ok(b[i])) { sb += b[i]; sq += q[i]; }
    return sq > 0 ? sb / sq : NaN;
  };

  /* ---------------- recession analysis ---------------- */
  SF.recession = (s, opt = {}) => {
    const months = new Set(opt.months || [10, 11, 12, 1, 2, 3, 4, 5]);
    const minLen = opt.minLen ?? 5, skip = opt.skip ?? 2;
    const q = s.q, n = s.n, inM = i => months.has(s.month[i]);
    const X = [], Y = [], segs = [], ratios = [];
    let i = 0;
    while (i < n - 1) {
      if (inM(i) && inM(i + 1) && q[i] > 0 && q[i + 1] > 0 && q[i + 1] < q[i]) {
        let j = i + 1;
        while (j + 1 < n && inM(j + 1) && q[j + 1] > 0 && q[j + 1] < q[j]) j++;
        const st = i + skip;
        if (j - st + 1 >= minLen) {
          for (let t = st; t < j; t++) { X.push((q[t] + q[t + 1]) / 2); Y.push(q[t] - q[t + 1]); ratios.push(q[t + 1] / q[t]); }
          segs.push({ i0: st, vals: q.slice(st, j + 1) });
        }
        i = j;
      } else i++;
    }
    const res = { X, Y, segments: segs, count: segs.length, a: NaN, b: NaN, r2: NaN, k: NaN, K: NaN };
    if (X.length >= 10) {
      const lx = X.map(Math.log), ly = Y.map(Math.log);
      const mx = SF.mean(lx), my = SF.mean(ly);
      let sxy = 0, sxx = 0, syy = 0;
      for (let t = 0; t < lx.length; t++) { sxy += (lx[t] - mx) * (ly[t] - my); sxx += (lx[t] - mx) ** 2; syy += (ly[t] - my) ** 2; }
      res.b = sxy / sxx; res.a = Math.exp(my - res.b * mx); res.r2 = sxy * sxy / (sxx * syy);
    }
    if (ratios.length) { res.k = SF.median(ratios); res.K = -1 / Math.log(res.k); }
    res.master = SF.masterRecession(segs);
    return res;
  };
  /* Matching-strip master recession curve: segments are slid along the time axis
     until each one starts on the curve built so far. */
  SF.masterRecession = segs => {
    if (!segs.length) return null;
    const order = segs.slice().sort((a, b) => b.vals[0] - a.vals[0]);
    const pts = []; // {t, q, seg}
    order[0].vals.forEach((v, i) => pts.push({ t: i, q: v, seg: 0 }));
    for (let k = 1; k < order.length; k++) {
      const v = order[k].vals, q0 = v[0];
      pts.sort((a, b) => a.t - b.t);
      let tStar = null;
      for (let j = 0; j < pts.length; j++) {
        if (pts[j].q <= q0) {
          if (j === 0) tStar = pts[0].t;
          else { const a = pts[j - 1], b = pts[j]; tStar = a.q === b.q ? b.t : a.t + (a.q - q0) / (a.q - b.q) * (b.t - a.t); }
          break;
        }
      }
      if (tStar === null) tStar = pts[pts.length - 1].t + 1;
      v.forEach((x, i) => pts.push({ t: tStar + i, q: x, seg: k }));
    }
    pts.sort((a, b) => a.t - b.t);
    const good = pts.filter(p => p.q > 0);
    const mt = SF.mean(good.map(p => p.t)), ml = SF.mean(good.map(p => Math.log(p.q)));
    let sxy = 0, sxx = 0;
    for (const p of good) { sxy += (p.t - mt) * (Math.log(p.q) - ml); sxx += (p.t - mt) ** 2; }
    const slope = sxy / sxx, Q0 = Math.exp(ml - slope * mt);
    return { points: pts, segments: order.length, Q0, K: -1 / slope, tMax: pts[pts.length - 1].t };
  };

  /* ---------------- annual series ---------------- */
  SF.annualMax = (s, startMonth, minFrac) =>
    SF.years(s, startMonth, minFrac).filter(g => g.usable).map(g => {
      let m = -Infinity, at = -1;
      for (let i = g.i0; i < g.i1; i++) if (ok(s.q[i]) && s.q[i] > m) { m = s.q[i]; at = i; }
      return { year: g.year, label: g.label, value: m, day: s.day0 + at };
    });
  SF.movingMean = (q, w) => {
    const out = new Array(q.length).fill(NaN);
    let sum = 0, cnt = 0;
    for (let i = 0; i < q.length; i++) {
      if (ok(q[i])) { sum += q[i]; cnt++; }
      if (i >= w && ok(q[i - w])) { sum -= q[i - w]; cnt--; }
      if (i >= w - 1 && cnt === w) out[i] = sum / w;
    }
    return out;
  };
  SF.annualMinMoving = (s, w, startMonth, minFrac) => {
    const mm = SF.movingMean(s.q, w);
    return SF.years(s, startMonth, minFrac).filter(g => g.usable).map(g => {
      let m = Infinity, at = -1;
      for (let i = g.i0; i < g.i1; i++) if (ok(mm[i]) && mm[i] < m) { m = mm[i]; at = i; }
      return { year: g.year, label: g.label, value: m, day: s.day0 + at };
    }).filter(r => ok(r.value));
  };
  SF.annualMean = (s, startMonth, minFrac, arr) => {
    const a = arr || s.q;
    return SF.years(s, startMonth, minFrac).filter(g => g.usable)
      .map(g => ({ year: g.year, label: g.label, value: SF.mean(a.slice(g.i0, g.i1)) }));
  };
  /* IMD seasons, by calendar year (winter = Jan–Feb) */
  SF.SEASONS = {
    'Winter (January to February)': [1, 2],
    'Pre-monsoon (March to May)': [3, 4, 5],
    'Monsoon (June to September)': [6, 7, 8, 9],
    'Post-monsoon (October to December)': [10, 11, 12]
  };
  SF.seasonalMean = (s, months, minFrac) => {
    const set = new Set(months), by = new Map();
    for (let i = 0; i < s.n; i++) {
      if (!set.has(s.month[i])) continue;
      let e = by.get(s.year[i]); if (!e) { e = { sum: 0, valid: 0, days: 0 }; by.set(s.year[i], e); }
      e.days++; if (ok(s.q[i])) { e.sum += s.q[i]; e.valid++; }
    }
    const out = [];
    for (const [y, e] of by) {
      let full = 0; for (const m of months) full += new Date(Date.UTC(y, m, 0)).getUTCDate();
      if (e.days === full && e.valid >= minFrac * full) out.push({ year: y, label: String(y), value: e.sum / e.valid });
    }
    return out.sort((a, b) => a.year - b.year);
  };

  /* ---------------- frequency analysis ---------------- */
  function lmoments(x) {
    const s = x.slice().sort((a, b) => a - b), n = s.length;
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) {
      b0 += s[i];
      b1 += i / (n - 1) * s[i];
      b2 += i * (i - 1) / ((n - 1) * (n - 2)) * s[i];
    }
    b0 /= n; b1 /= n; b2 /= n;
    const l1 = b0, l2 = 2 * b1 - b0, l3 = 6 * b2 - 6 * b1 + b0;
    return { l1, l2, t3: l3 / l2 };
  }
  SF.lmoments = lmoments;
  const bisect = (f, target, lo, hi) => {
    for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2; if (f(m) < target) lo = m; else hi = m; }
    return (lo + hi) / 2;
  };
  SF.DISTRIBUTIONS = {
    gumbel: {
      name: 'Gumbel (EV1)',
      fit(x) {
        const L = lmoments(x), alpha = L.l2 / Math.LN2, xi = L.l1 - 0.5772156649 * alpha;
        return {
          params: { location: xi, scale: alpha },
          quantile: F => xi - alpha * Math.log(-Math.log(F)),
          cdf: v => Math.exp(-Math.exp(-(v - xi) / alpha))
        };
      }
    },
    gev: {
      name: 'GEV',
      fit(x) {
        const L = lmoments(x), c = 2 / (3 + L.t3) - Math.LN2 / Math.log(3);
        const k = 7.8590 * c + 2.9554 * c * c;
        if (Math.abs(k) < 1e-6) return SF.DISTRIBUTIONS.gumbel.fit(x);
        const g = SF.gamma(1 + k), alpha = L.l2 * k / ((1 - Math.pow(2, -k)) * g);
        const xi = L.l1 - alpha * (1 - g) / k;
        return {
          params: { location: xi, scale: alpha, shape: k },
          quantile: F => xi + alpha / k * (1 - Math.pow(-Math.log(F), k)),
          cdf: v => {
            const z = 1 - k * (v - xi) / alpha;
            if (z <= 0) return k > 0 ? 1 : 0;
            return Math.exp(-Math.exp(Math.log(z) / k));
          }
        };
      }
    },
    lp3: {
      name: 'Log-Pearson Type III',
      fit(x) {
        const lx = x.filter(v => v > 0).map(Math.log10);
        const m = SF.mean(lx), sd = SF.std(lx), g = SF.skew(lx);
        const K = z => Math.abs(g) < 1e-6 ? z : (2 / g) * (Math.pow(1 + g * z / 6 - g * g / 36, 3) - 1);
        const quantile = F => Math.pow(10, m + K(SF.normInv(F)) * sd);
        return {
          params: { 'mean of log10': m, 'standard deviation of log10': sd, 'skew of log10': g },
          quantile,
          cdf: v => v <= 0 ? 0 : bisect(F => Math.log(quantile(F)), Math.log(v), 1e-7, 1 - 1e-7)
        };
      }
    },
    lognormal: {
      name: 'Log-normal',
      fit(x) {
        const lx = x.filter(v => v > 0).map(Math.log), mu = SF.mean(lx), sg = SF.std(lx);
        return {
          params: { 'mean of ln': mu, 'standard deviation of ln': sg },
          quantile: F => Math.exp(mu + sg * SF.normInv(F)),
          cdf: v => v <= 0 ? 0 : SF.normCdf((Math.log(v) - mu) / sg)
        };
      }
    }
  };
  /* Kolmogorov–Smirnov distance between the data and a fitted distribution */
  SF.ksDistance = (x, fit) => {
    const s = x.slice().sort((a, b) => a - b), n = s.length; let D = 0;
    for (let i = 0; i < n; i++) { const F = fit.cdf(s[i]); D = Math.max(D, Math.abs(F - (i + 1) / n), Math.abs(F - i / n)); }
    return D;
  };
  SF.ksCritical = n => 1.36 / Math.sqrt(n);
  /* Gringorten plotting positions (non-exceedance) */
  SF.plottingPositions = x => {
    const s = x.slice().sort((a, b) => a - b), n = s.length;
    return s.map((v, i) => ({ value: v, F: (i + 1 - 0.44) / (n + 0.12) }));
  };
  SF.RETURN_PERIODS = [2, 5, 10, 25, 50, 100, 200, 500];
  SF.frequencyAnalysis = (x, opt = {}) => {
    const Ts = opt.returnPeriods || SF.RETURN_PERIODS, B = opt.bootstrap ?? 500, rnd = SF.rng(opt.seed || 42);
    const out = {};
    for (const key of Object.keys(SF.DISTRIBUTIONS)) {
      const D = SF.DISTRIBUTIONS[key], fit = D.fit(x);
      const q = Ts.map(T => fit.quantile(1 - 1 / T));
      const boot = Ts.map(() => []);
      for (let b = 0; b < B; b++) {
        const xs = x.map(() => x[Math.floor(rnd() * x.length)]);
        try {
          const f = D.fit(xs);
          Ts.forEach((T, j) => { const v = f.quantile(1 - 1 / T); if (ok(v)) boot[j].push(v); });
        } catch (e) { /* skip a failed resample */ }
      }
      out[key] = {
        key, name: D.name, fit, params: fit.params, quantiles: q,
        lower: boot.map(a => SF.quantile(a, 0.025)), upper: boot.map(a => SF.quantile(a, 0.975)),
        ks: SF.ksDistance(x, fit)
      };
    }
    const ranked = Object.values(out).sort((a, b) => a.ks - b.ks);
    return { returnPeriods: Ts, fits: out, best: ranked[0].key, ranked: ranked.map(r => r.key), ksCritical: SF.ksCritical(x.length), n: x.length };
  };

  /* low-flow frequency (non-exceedance), with zero years handled by conditional probability */
  SF.lowFlowQuantile = (x, nonExceed) => {
    const pos = x.filter(v => v > 0), p0 = 1 - pos.length / x.length;
    if (p0 >= nonExceed) return 0;
    if (pos.length < 5) return NaN;
    const Fc = (nonExceed - p0) / (1 - p0);
    return SF.DISTRIBUTIONS.lp3.fit(pos).quantile(Fc);
  };

  /* ---------------- droughts (threshold level method) ---------------- */
  SF.droughts = (s, opt = {}) => {
    const sorted = SF.sortedAsc(s.q);
    const thr = SF.flowExceeded(sorted, opt.exceedance ?? 80);
    const pool = opt.pool ?? 5, minDur = opt.minDuration ?? 5, toVol = opt.toVolume || (d => d);
    const raw = []; let i = 0; const q = s.q;
    while (i < s.n) {
      if (!(ok(q[i]) && q[i] < thr)) { i++; continue; }
      let j = i, def = 0, mn = Infinity;
      while (j < s.n && ok(q[j]) && q[j] < thr) { def += thr - q[j]; mn = Math.min(mn, q[j]); j++; }
      raw.push({ i0: i, i1: j - 1, deficit: def, minFlow: mn, below: j - i }); i = j;
    }
    const pooled = [];
    for (const e of raw) {
      const last = pooled[pooled.length - 1];
      let canPool = last && e.i0 - last.i1 - 1 <= pool;
      if (canPool) for (let t = last.i1 + 1; t < e.i0; t++) if (!ok(q[t])) { canPool = false; break; }
      if (canPool) { last.i1 = e.i1; last.deficit += e.deficit; last.minFlow = Math.min(last.minFlow, e.minFlow); last.below += e.below; }
      else pooled.push({ ...e });
    }
    const events = pooled.filter(e => e.i1 - e.i0 + 1 >= minDur).map(e => ({
      start: s.day0 + e.i0, end: s.day0 + e.i1, duration: e.i1 - e.i0 + 1,
      deficit: toVol(e.deficit), minFlow: e.minFlow, i0: e.i0, i1: e.i1
    }));
    return { threshold: thr, events };
  };

  /* ---------------- trend tests ---------------- */
  SF.mannKendall = (t, x) => {
    const n = x.length; if (n < 4) return null;
    let S = 0;
    for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) S += Math.sign(x[j] - x[i]);
    const counts = new Map(); for (const v of x) counts.set(v, (counts.get(v) || 0) + 1);
    let tie = 0; for (const c of counts.values()) if (c > 1) tie += c * (c - 1) * (2 * c + 5);
    const V = (n * (n - 1) * (2 * n + 5) - tie) / 18;
    const Z = S > 0 ? (S - 1) / Math.sqrt(V) : S < 0 ? (S + 1) / Math.sqrt(V) : 0;
    const p = 2 * (1 - SF.normCdf(Math.abs(Z)));
    const slopes = [];
    for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) if (t[j] !== t[i]) slopes.push((x[j] - x[i]) / (t[j] - t[i]));
    const slope = SF.median(slopes), intercept = SF.median(x) - slope * SF.median(t);
    return { n, S, Z, p, slope, intercept, tau: S / (n * (n - 1) / 2) };
  };
  SF.pettitt = (t, x) => {
    const n = x.length; if (n < 6) return null;
    let K = 0, at = -1; const U = [];
    for (let k = 0; k < n - 1; k++) {
      let u = 0;
      for (let i = 0; i <= k; i++) for (let j = k + 1; j < n; j++) u += Math.sign(x[i] - x[j]);
      U.push(u); if (Math.abs(u) > K) { K = Math.abs(u); at = k; }
    }
    const p = Math.min(1, 2 * Math.exp(-6 * K * K / (n ** 3 + n ** 2)));
    return { K, index: at, changeAfter: t[at], changeYear: t[at + 1], p, meanBefore: SF.mean(x.slice(0, at + 1)), meanAfter: SF.mean(x.slice(at + 1)) };
  };

  /* ---------------- signatures ---------------- */
  /* qmm: flow in mm/day if the area is known (else in the user's unit); p: rainfall mm/day or null */
  SF.signatures = (s, qUse, pUse, opt = {}) => {
    const q = qUse, startMonth = opt.startMonth || 6;
    const sorted = SF.sortedAsc(q), valid = sorted.length, yrs = valid / 365.25;
    const med = SF.quantileSorted(sorted, 0.5), mean = SF.mean(sorted);
    const runs = mask => { const r = []; let c = 0; for (const m of mask) { if (m) c++; else if (c) { r.push(c); c = 0; } } if (c) r.push(c); return r; };
    const hi = q.map(v => ok(v) && v > 9 * med), lo = q.map(v => ok(v) && v < 0.2 * mean);
    const hiRuns = runs(hi), loRuns = runs(lo);
    let fl = 0, fs = 0;
    for (let i = 1; i < q.length; i++) if (ok(q[i]) && ok(q[i - 1])) { fl += Math.abs(q[i] - q[i - 1]); fs += q[i]; }
    const lh = SF.baseflow(q, 'lh');
    const hfd = [];
    for (const g of SF.years(s, startMonth, 0.9)) {
      if (!g.usable) continue;
      let tot = 0; for (let i = g.i0; i < g.i1; i++) if (ok(q[i])) tot += q[i];
      let c = 0;
      for (let i = g.i0; i < g.i1; i++) { if (ok(q[i])) c += q[i]; if (c >= tot / 2) { hfd.push(i - g.i0 + 1); break; } }
    }
    const rec = SF.recession({ ...s, q }, { months: opt.recessionMonths });
    const out = {
      years: yrs, missingPct: 100 * (1 - valid / q.length), mean, median: med,
      q5: SF.flowExceeded(sorted, 5), q95: SF.flowExceeded(sorted, 95),
      cv: SF.std(sorted) / mean, fdcSlope: SF.fdcSlope(sorted),
      bfi: SF.bfi(q, lh), flashiness: fs > 0 ? fl / fs : NaN,
      highFreq: hi.filter(Boolean).length / yrs, highDur: hiRuns.length ? SF.mean(hiRuns) : 0,
      lowFreq: lo.filter(Boolean).length / yrs, lowDur: loRuns.length ? SF.mean(loRuns) : 0,
      zeroPct: 100 * sorted.filter(v => v === 0).length / valid,
      halfFlowDate: hfd.length ? SF.mean(hfd) : NaN,
      recA: rec.a, recB: rec.b, recR2: rec.r2, recK: rec.K
    };
    if (pUse) {
      let sq = 0, sp = 0;
      for (let i = 0; i < q.length; i++) if (ok(q[i]) && ok(pUse[i])) { sq += q[i]; sp += pUse[i]; }
      out.runoffRatio = sp > 0 ? sq / sp : NaN;
      const ann = [];
      for (const g of SF.years(s, startMonth, 0.9)) {
        if (!g.usable) continue;
        let aq = 0, ap = 0, c = 0;
        for (let i = g.i0; i < g.i1; i++) if (ok(q[i]) && ok(pUse[i])) { aq += q[i]; ap += pUse[i]; c++; }
        if (c > 0.9 * g.total) ann.push({ q: aq / c, p: ap / c });
      }
      if (ann.length >= 5) {
        const mq = SF.mean(ann.map(a => a.q)), mp = SF.mean(ann.map(a => a.p));
        const e = ann.map(a => ((a.q - mq) / mq) / ((a.p - mp) / mp)).filter(ok);
        out.elasticity = SF.median(e);
      } else out.elasticity = NaN;
    }
    return out;
  };

  /* ---------------- example data ---------------- */
  /* A made-up Western Ghats style catchment so people can try the app.
     Simple two-store bucket model driven by random monsoon rain. */
  SF.exampleData = () => {
    const r = SF.rng(7), area = 1500;
    const start = SF.dayFromYMD(1990, 6, 1), end = SF.dayFromYMD(2020, 5, 31);
    const rows = []; let soil = 150, gw = 80;
    for (let d = start; d <= end; d++) {
      const dt = new Date(d * DAY), m = dt.getUTCMonth() + 1, y = dt.getUTCFullYear();
      const wet = { 6: 0.75, 7: 0.85, 8: 0.8, 9: 0.6, 10: 0.35, 5: 0.15, 11: 0.12 }[m] || 0.03;
      const mean = { 6: 26, 7: 32, 8: 24, 9: 16, 10: 10 }[m] || 7;
      const trend = 1 - 0.004 * (y - 1990);
      const rain = r() < wet ? -Math.log(1 - r()) * mean * trend : 0;
      const et = m >= 6 && m <= 9 ? 3 : m >= 3 && m <= 5 ? 4.5 : 3.5;
      soil += rain;
      const quick = soil > 300 ? (soil - 300) * 0.6 : 0; soil -= quick;
      const perc = 0.02 * soil; soil -= perc;
      soil = Math.max(0, soil - Math.min(soil, et * Math.min(1, soil / 200)));
      gw += perc; const base = 0.025 * gw; gw -= base;
      const qmm = quick + base;
      rows.push([SF.fmtDay(d), +(qmm * area / 86.4).toFixed(2), +rain.toFixed(1)]);
    }
    // a few real-life problems for the quality check
    for (let k = 4100; k < 4125; k++) rows[k][1] = null;
    for (let k = 0; k < 40; k++) rows[Math.floor(r() * rows.length)][1] = null;
    for (let k = 7000; k < 7014; k++) rows[k][1] = rows[6999][1];
    rows[9500][1] = -999;
    return { header: ['Date', 'Streamflow (m3/s)', 'Rainfall (mm)'], rows, area };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = SF; else root.SF = SF;
})(typeof self !== 'undefined' ? self : this);

/* Streamflow Lab — page code. All the hydrology is in stats.js. */
(function () {
  'use strict';
  const ok = SF.ok;
  const C = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
  const GREY = '#9aa0a6';
  const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const GAP_FILL_URL = 'https://hpmadival.github.io/Hydro-Gap-Fill/';

  const STEPS = [
    { id: 'load', title: 'Load your data' },
    { id: 'check', title: 'Check data quality' },
    { id: 'look', title: 'Look at the data' },
    { id: 'fdc', title: 'Flow duration curve' },
    { id: 'baseflow', title: 'Baseflow' },
    { id: 'recession', title: 'Recession' },
    { id: 'floods', title: 'Floods' },
    { id: 'low', title: 'Low flows and droughts' },
    { id: 'signatures', title: 'Signatures' },
    { id: 'trends', title: 'Trends' },
    { id: 'download', title: 'Download results' }
  ];

  /* ---------- app state ---------- */
  const S = {
    step: 'load', visited: new Set(['load']),
    file: null,          // { name, sheets: {name: rows[][]}, sheet }
    settings: { unit: 'cms', area: '', startMonth: 6, minValid: 90, negMissing: true, missingCodes: '-999, -9999',
      skipRows: 0, dateMode: 'one', dateCol: 0, yCol: 0, mCol: 1, dCol: 2, flowCol: 1, rainCol: -1, dateOrder: 'auto', header: true },
    series: null, dates: null, name: '',
    opts: {
      baseflow: { lhAlpha: 0.925, eAlpha: 0.98, bfiMax: 0.8 },
      recession: { months: [10, 11, 12, 1, 2, 3, 4, 5], minLen: 5, skip: 2 },
      floods: { show: ['gumbel', 'gev', 'lp3', 'lognormal'], band: 'best', T: 100 },
      low: { window: 7, exceedance: 80, pool: 5, minDuration: 5 },
      fdc: { log: true, compare: false, a0: null, a1: null, b0: null, b1: null },
      look: { log: false },
      trends: { series: 'Annual mean flow' }
    },
    cache: {}, figs: {}
  };

  /* ---------- small helpers ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function fmt(v, d) {
    if (!ok(v)) return '–';
    if (d !== undefined) return v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
    const a = Math.abs(v);
    if (a >= 1000) return v.toLocaleString('en-IN', { maximumFractionDigits: 0 });
    if (a >= 100) return v.toLocaleString('en-IN', { maximumFractionDigits: 1 });
    if (a >= 1) return v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    if (a === 0) return '0';
    return Number(v.toPrecision(3)).toString();
  }
  const round = (v, sig = 4) => ok(v) ? Number(v.toPrecision(sig)) : '';
  const U = () => S.settings.unit === 'cms' ? 'm³/s' : 'mm/day';
  const flowTitle = () => `Flow (${U()})`;
  const area = () => { const a = parseFloat(S.settings.area); return a > 0 ? a : null; };
  const nullify = a => a.map(v => ok(v) ? v : null);
  function toast(msg, ms = 3200) {
    const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), ms);
  }
  function cached(key, fn) { if (!(key in S.cache)) S.cache[key] = fn(); return S.cache[key]; }
  function table(head, rows, opt = {}) {
    const cls = i => (opt.textCols || []).includes(i) ? ' class="text"' : '';
    return `<div class="table-wrap"${opt.maxHeight ? ` style="max-height:${opt.maxHeight}px"` : ''}><table><thead><tr>${head.map((h, i) => `<th${cls(i)}>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${cls(i)}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  const card = (k, v, s, flag) => `<div class="card${flag ? ' flag' : ''}"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
  const about = (title, html, open = false) => `<details class="about"${open ? ' open' : ''}><summary>${title}</summary>${html}</details>`;
  const yearsLabel = () => S.settings.startMonth === 1 ? 'calendar years (January to December)' : `water years (${MONTH_LONG[S.settings.startMonth - 1]} to ${MONTH_LONG[(S.settings.startMonth + 10) % 12]})`;

  /* volume of a deficit: m³/s·day → million m³, or mm/day·day → mm */
  const deficitUnit = () => S.settings.unit === 'cms' ? 'million m³' : 'mm';
  const toVolume = d => S.settings.unit === 'cms' ? d * 86400 / 1e6 : d;

  /* ---------- plots ---------- */
  const AX = { showline: true, linecolor: '#9a9a9a', gridcolor: '#efefef', zeroline: false, ticks: 'outside', tickcolor: '#bbb', automargin: true };
  function baseLayout(extra) {
    const L = {
      font: { family: 'system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif', size: 13, color: '#191919' },
      paper_bgcolor: '#fff', plot_bgcolor: '#fff', margin: { l: 70, r: 24, t: 48, b: 56 },
      hovermode: 'closest', hoverlabel: { bgcolor: '#fff', bordercolor: '#ccc', font: { color: '#191919' } },
      legend: { orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom', bgcolor: 'rgba(0,0,0,0)' },
      xaxis: { ...AX }, yaxis: { ...AX }
    };
    return deepMerge(L, extra || {});
  }
  function deepMerge(a, b) {
    for (const k of Object.keys(b)) {
      if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') a[k] = deepMerge({ ...a[k] }, b[k]);
      else a[k] = b[k];
    }
    return a;
  }
  /* draws a chart and remembers it for the figure download */
  function plot(div, name, data, layout, cfg = {}) {
    const L = baseLayout(layout);
    // keep the legend in its own row between the title and the chart
    const legendItems = data.filter(d => d.showlegend !== false).length;
    if (L.showlegend !== false && legendItems > 1) {
      L.margin = { ...L.margin, t: 92 };
      L.title = { ...(L.title || {}), y: 0.985, yanchor: 'top', yref: 'container' };
    }
    // log axes: label only 1, 10, 100 ... so the numbers do not crowd
    for (const k of Object.keys(L)) if (/^[xy]axis\d*$/.test(k) && L[k].type === 'log' && L[k].dtick === undefined) L[k].dtick = 1;
    const fileName = 'Streamflow Lab - ' + name;
    S.figs[name] = { data, layout: L, width: div.clientWidth || 1000, height: div.clientHeight || 420 };
    Plotly.react(div, data, L, {
      responsive: true, displaylogo: false,
      modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d'],
      toImageButtonOptions: { format: 'png', scale: 3, filename: fileName }, ...cfg
    });
  }

  /* ---------- navigation ---------- */
  function renderNav() {
    const nav = $('#steps');
    nav.innerHTML = STEPS.map((st, i) => {
      const enabled = st.id === 'load' || !!S.series;
      const cls = ['step-btn', S.step === st.id ? 'active' : '', S.visited.has(st.id) && S.step !== st.id ? 'done' : ''].join(' ');
      return `<button class="${cls}" data-step="${st.id}" ${enabled ? '' : 'disabled'}><span class="num">${i + 1}</span>${st.title}</button>`;
    }).join('');
    nav.querySelectorAll('button').forEach(b => b.onclick = () => go(b.dataset.step));
    const chip = $('#dataset-chip');
    if (S.series) {
      chip.classList.remove('hidden');
      chip.innerHTML = `<b>${esc(S.name)}</b>${SF.fmtDay(S.series.day0)} to ${SF.fmtDay(S.series.day0 + S.series.n - 1)}<br>Flow in ${U()}${area() ? `, area ${fmt(area())} km²` : ''}`;
    } else chip.classList.add('hidden');
  }
  function go(id) {
    S.step = id; S.visited.add(id);
    renderNav();
    const main = $('#main');
    main.innerHTML = '';
    document.querySelector('main').scrollTop = 0;
    RENDER[id](main);
  }
  function nextButton(id) {
    const i = STEPS.findIndex(s => s.id === id);
    if (i < 0 || i >= STEPS.length - 1) return '';
    return `<div class="btn-row"><button class="btn secondary" data-next="${STEPS[i + 1].id}">Next: ${STEPS[i + 1].title} →</button></div>`;
  }
  function wireNext(root) { root.querySelectorAll('[data-next]').forEach(b => b.onclick = () => go(b.dataset.next)); }

  /* ================= hand-over to and from Hydro Gap Fill (same website, so the browser can pass the data) ================= */
  const HANDOFF_OUT = 'hpm.handoff.toGapFill', HANDOFF_IN = 'hpm.handoff.toStreamflowLab';
  function sendToGapFill() {
    const s = S.series, r = v => ok(v) ? v : '';
    const head = ['Date', `Flow (${U()})`, ...(s.p ? ['Rainfall (mm)'] : [])];
    const rows = S.dates.map((d, i) => [d, r(s.q[i]), ...(s.p ? [r(s.p[i])] : [])]);
    const csv = [head, ...rows].map(x => x.join(',')).join('\n');
    try { localStorage.setItem(HANDOFF_OUT, JSON.stringify({ from: 'Streamflow Lab', name: S.name, csv, unit: U(), area: area(), at: Date.now() })); }
    catch (e) { toast('Your browser blocked the hand-over. Download the daily data CSV and load it in Hydro Gap Fill instead.', 6000); return; }
    window.open(GAP_FILL_URL + '?from=streamflow-lab', '_blank', 'noopener');
  }
  function receiveFromGapFill() {
    try {
      if (!/from=hydro-gap-fill/.test(location.search)) return;
      const msg = JSON.parse(localStorage.getItem(HANDOFF_IN) || 'null');
      if (!msg || !msg.csv) return;
      localStorage.removeItem(HANDOFF_IN);
      history.replaceState(null, '', location.pathname);
      S.file = { name: msg.name || 'Filled record', sheets: { Data: parseCSV(msg.csv) }, sheet: 'Data' };
      guessColumns();
      S.settings.dateOrder = 'ymd';
      if (msg.area > 0) S.settings.area = String(msg.area);
      if (/mm/.test(msg.unit || '') && !/m³|m3/.test(msg.unit || '')) S.settings.unit = 'mmd';
      setTimeout(() => toast('Filled record received from Hydro Gap Fill. Check the columns, then press “Use this data”.', 7000), 300);
    } catch (e) { console.error(e); }
  }

  /* ================= STEP 1: LOAD ================= */
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const lines = text.split(/\r\n|\n|\r/).filter(l => l.trim() !== '');
    const first = lines.slice(0, 20).join('\n');
    const cands = [',', ';', '\t', '|'];
    let delim = cands.map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0];
    delim = delim[1] > Math.min(20, lines.length) ? delim[0] : null;
    return lines.map(line => {
      if (!delim) return line.trim().split(/\s+/);
      const out = []; let cur = '', q = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
        else if (ch === '"') q = true;
        else if (ch === delim) { out.push(cur.trim()); cur = ''; }
        else cur += ch;
      }
      out.push(cur.trim());
      return out;
    });
  }
  async function readFile(file) {
    const name = file.name.replace(/\.[^.]+$/, '');
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    let sheets = {};
    if (['xlsx', 'xls', 'xlsm', 'ods'].includes(ext)) {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      for (const sn of wb.SheetNames) {
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: null, blankrows: false });
        if (rows.length) sheets[sn] = rows;
      }
    } else {
      sheets['Data'] = parseCSV(await file.text());
    }
    if (!Object.keys(sheets).length) throw new Error('The file looks empty.');
    S.file = { name, sheets, sheet: Object.keys(sheets)[0] };
    guessColumns();
  }
  function currentRows() { return S.file ? S.file.sheets[S.file.sheet].slice(S.settings.skipRows) : []; }
  function isHeaderRow(row) {
    if (!row) return false;
    return row.some(c => typeof c === 'string' && c.trim() !== '' && !ok(Number(c.replace(/,/g, ''))) && SF.parseDateColumn([c]).bad === 1);
  }
  function guessColumns() {
    const st = S.settings;
    // skip leading title lines: find the first row followed by mostly numeric rows
    const all = S.file.sheets[S.file.sheet];
    st.skipRows = 0;
    for (let i = 0; i < Math.min(30, all.length - 2); i++) {
      const r = all[i + 1] || [];
      const nums = r.filter(c => ok(typeof c === 'number' ? c : Number(String(c ?? '').replace(/,/g, '')))).length;
      if (nums >= 1 && r.length >= 2 && (all[i] || []).filter(c => c !== null && c !== '').length >= 2) { st.skipRows = i; break; }
    }
    const rows = currentRows();
    st.header = isHeaderRow(rows[0]);
    const head = st.header ? rows[0].map(h => String(h ?? '')) : [];
    const ncol = Math.max(...rows.slice(0, 50).map(r => r.length));
    const find = re => head.findIndex(h => re.test(h));
    const y = find(/^\s*(year|yr|yyyy)\s*$/i), m = find(/^\s*(month|mon|mm)\s*$/i), d = find(/^\s*(day|dd|date of month)\s*$/i);
    if (y >= 0 && m >= 0 && d >= 0 && find(/date/i) < 0) { st.dateMode = 'ymd'; st.yCol = y; st.mCol = m; st.dCol = d; }
    else { st.dateMode = 'one'; st.dateCol = Math.max(0, find(/date|time/i)); }
    let f = find(/flow|discharge|runoff|q\b|q\s*\(|cumec|m3|cms/i);
    const used = st.dateMode === 'one' ? [st.dateCol] : [st.yCol, st.mCol, st.dCol];
    if (f < 0 || used.includes(f)) { f = 0; while (used.includes(f) && f < ncol - 1) f++; }
    st.flowCol = f;
    const r = find(/rain|precip|prcp|pcp|ppt/i);
    st.rainCol = r >= 0 && r !== f ? r : -1;
    const fh = head[f] || '';
    if (/mm/i.test(fh) && !/m3|m³|cumec/i.test(fh)) st.unit = 'mmd';
    else st.unit = 'cms';
  }
  function columnNames() {
    const rows = currentRows();
    const ncol = Math.max(1, ...rows.slice(0, 50).map(r => r.length));
    return Array.from({ length: ncol }, (_, i) => S.settings.header && rows[0] && rows[0][i] !== null && rows[0][i] !== undefined && String(rows[0][i]).trim() !== ''
      ? String(rows[0][i]) : `Column ${i + 1}`);
  }
  function applyData() {
    const st = S.settings, rows = currentRows().slice(st.header ? 1 : 0);
    if (rows.length < 365) throw new Error('There are fewer than 365 rows. Streamflow Lab needs at least one year of daily data.');
    let days, bad, order = '';
    if (st.dateMode === 'one') {
      const r = SF.parseDateColumn(rows.map(x => x[st.dateCol]), st.dateOrder);
      days = r.days; bad = r.bad; order = r.order;
    } else {
      days = rows.map(x => SF.dayFromYMD(+x[st.yCol], +x[st.mCol], +x[st.dCol]));
      bad = days.filter(d => d === null).length;
    }
    if (bad > rows.length * 0.5) throw new Error('Most dates could not be read. Check the date column and the date format.');
    const codes = st.missingCodes.split(/[,\s]+/).map(Number).filter(ok);
    const s = SF.buildSeries(days, rows.map(x => x[st.flowCol]), st.rainCol >= 0 ? rows.map(x => x[st.rainCol]) : null, codes);
    if (!s) throw new Error('No usable rows were found.');
    if (s.n > 200 * 366) throw new Error('The dates span more than 200 years, which usually means some dates were read wrongly.');
    SF.cleanSeries(s, st.negMissing);
    s.unreadDates = bad; s.dateOrder = order;
    S.series = s;
    S.dates = Array.from({ length: s.n }, (_, i) => SF.fmtDay(s.day0 + i));
    S.cache = {}; S.figs = {}; S.name = S.file.name;
    const fy = s.year[0], ly = s.year[s.n - 1], mid = Math.round((fy + ly) / 2);
    Object.assign(S.opts.fdc, { a0: fy, a1: mid - 1, b0: mid, b1: ly });
  }
  function loadExample() {
    const ex = SF.exampleData();
    S.file = { name: 'Example catchment (made-up data)', sheets: { Data: [ex.header, ...ex.rows] }, sheet: 'Data' };
    guessColumns();
    S.settings.area = String(ex.area);
    S.settings.unit = 'cms';
  }

  function renderLoad(root) {
    const st = S.settings;
    let html = `<h1>Load your data</h1>
      <p class="lead">Upload a file of daily streamflow. A CSV, text or Excel file works, with one row per day: a date and a flow value. A rainfall column is optional and adds runoff ratio and elasticity to the results.</p>
      ${about('What kind of file works?', `<ul>
        <li>One row per day. The date can be in one column (for example 01-06-2001, 2001-06-01 or an Excel date) or split into Year, Month and Day columns.</li>
        <li>Flow in m³/s (cumecs) or in mm/day. If you know the catchment area, enter it. The app then also converts flow to mm/day for the signatures.</li>
        <li>Missing days can be blank or a code such as −999. Days missing from the file are also treated as gaps.</li>
        <li>Title lines above the table, such as a station name from a CWC or India-WRIS download, are skipped automatically.</li></ul>`)}
      <div class="drop" id="drop"><b>Drop your file here, or click to choose</b><p>CSV, TXT, XLSX or XLS. The file is read inside your browser and never uploaded anywhere.</p>
      <input type="file" id="file" accept=".csv,.txt,.tsv,.dat,.xlsx,.xls,.xlsm,.ods" hidden></div>
      <div class="btn-row"><button class="btn secondary" id="example">Try it with example data</button>
      <span class="caption" style="margin:0">The example is a made-up monsoon catchment of 1,500 km² with 30 years of flow and rainfall, with a few gaps and errors built in.</span></div>`;
    if (S.file) {
      const names = columnNames();
      const opt = (sel) => names.map((n, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');
      const sheets = Object.keys(S.file.sheets);
      html += `<h2>Tell the app what each column is</h2>
      <p class="lead">File: <b>${esc(S.file.name)}</b>. Check the guesses below, then press “Use this data”.</p>
      <div class="controls">
        ${sheets.length > 1 ? `<label class="field"><span>Sheet</span><select id="sheet">${sheets.map(s => `<option ${s === S.file.sheet ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>` : ''}
        <label class="field"><span>Skip lines at the top</span><input type="number" id="skip" min="0" value="${st.skipRows}"></label>
        <label class="field check"><input type="checkbox" id="header" ${st.header ? 'checked' : ''}><span>First line is column names</span></label>
        <label class="field"><span>Dates are in</span><select id="dmode"><option value="one" ${st.dateMode === 'one' ? 'selected' : ''}>One date column</option><option value="ymd" ${st.dateMode === 'ymd' ? 'selected' : ''}>Year, Month, Day columns</option></select></label>
        ${st.dateMode === 'one' ? `
          <label class="field"><span>Date column</span><select id="dcol">${opt(st.dateCol)}</select></label>
          <label class="field"><span>Date format</span><select id="dorder">
            <option value="auto" ${st.dateOrder === 'auto' ? 'selected' : ''}>Work it out</option>
            <option value="dmy" ${st.dateOrder === 'dmy' ? 'selected' : ''}>Day Month Year (31-12-2001)</option>
            <option value="mdy" ${st.dateOrder === 'mdy' ? 'selected' : ''}>Month Day Year (12-31-2001)</option>
            <option value="ymd" ${st.dateOrder === 'ymd' ? 'selected' : ''}>Year Month Day (2001-12-31)</option></select></label>` : `
          <label class="field"><span>Year column</span><select id="ycol">${opt(st.yCol)}</select></label>
          <label class="field"><span>Month column</span><select id="mcol">${opt(st.mCol)}</select></label>
          <label class="field"><span>Day column</span><select id="dycol">${opt(st.dCol)}</select></label>`}
        <label class="field"><span>Flow column</span><select id="fcol">${opt(st.flowCol)}</select></label>
        <label class="field"><span>Rainfall column (optional)</span><select id="rcol"><option value="-1">No rainfall</option>${opt(st.rainCol)}</select></label>
      </div>
      <div class="controls">
        <label class="field"><span>Flow unit</span><select id="unit"><option value="cms" ${st.unit === 'cms' ? 'selected' : ''}>m³/s (cumecs)</option><option value="mmd" ${st.unit === 'mmd' ? 'selected' : ''}>mm/day</option></select></label>
        <label class="field"><span>Catchment area (km²)</span><input type="number" id="area" min="0" step="any" placeholder="optional" value="${esc(st.area)}"></label>
        <label class="field"><span>Year starts in</span><select id="ystart">${MONTH_LONG.map((m, i) => `<option value="${i + 1}" ${i + 1 === st.startMonth ? 'selected' : ''}>${m}${i === 5 ? ' (Indian water year)' : i === 0 ? ' (calendar year)' : ''}</option>`).join('')}</select></label>
        <label class="field"><span>Minimum data in a year (%)</span><input type="number" id="minv" min="50" max="100" value="${st.minValid}"><small>Years with less are left out of yearly results</small></label>
        <label class="field"><span>Missing value codes</span><input type="text" id="codes" value="${esc(st.missingCodes)}"></label>
        <label class="field check"><input type="checkbox" id="neg" ${st.negMissing ? 'checked' : ''}><span>Treat negative flows as missing</span></label>
      </div>
      <h3>First rows of the file</h3>
      ${previewTable()}
      <div class="btn-row"><button class="btn" id="apply">Use this data →</button><span id="apply-msg" class="caption" style="margin:0"></span></div>`;
    }
    root.innerHTML = html;
    const drop = $('#drop', root), input = $('#file', root);
    drop.onclick = () => input.click();
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]); };
    input.onchange = () => input.files[0] && handleFile(input.files[0]);
    $('#example', root).onclick = () => { loadExample(); go('load'); };
    if (!S.file) return;
    const bind = (id, key, conv = v => v, rerender = true) => {
      const e = $('#' + id, root); if (!e) return;
      e.onchange = () => { st[key] = e.type === 'checkbox' ? e.checked : conv(e.value); if (rerender) go('load'); };
    };
    const sh = $('#sheet', root); if (sh) sh.onchange = () => { S.file.sheet = sh.value; guessColumns(); go('load'); };
    bind('skip', 'skipRows', v => Math.max(0, parseInt(v) || 0));
    bind('header', 'header'); bind('dmode', 'dateMode');
    bind('dcol', 'dateCol', Number); bind('dorder', 'dateOrder', v => v, false);
    bind('ycol', 'yCol', Number); bind('mcol', 'mCol', Number); bind('dycol', 'dCol', Number);
    bind('fcol', 'flowCol', Number); bind('rcol', 'rainCol', Number);
    bind('unit', 'unit', v => v, false); bind('area', 'area', v => v, false);
    bind('ystart', 'startMonth', Number, false); bind('minv', 'minValid', v => Math.min(100, Math.max(50, +v || 90)), false);
    bind('codes', 'missingCodes', v => v, false); bind('neg', 'negMissing', null, false);
    $('#apply', root).onclick = () => {
      try {
        applyData();
        const s = S.series;
        toast(`Loaded ${fmt(s.n)} days, ${SF.fmtDay(s.day0)} to ${SF.fmtDay(s.day0 + s.n - 1)}.`);
        go('check');
      } catch (e) { $('#apply-msg', root).innerHTML = `<span style="color:#b42318">${esc(e.message)}</span>`; }
    };
  }
  function previewTable() {
    const rows = currentRows();
    const names = columnNames();
    const body = rows.slice(S.settings.header ? 1 : 0, (S.settings.header ? 1 : 0) + 8)
      .map(r => names.map((_, i) => esc(r[i] ?? '')));
    return table(names.map(esc), body, { maxHeight: 300 });
  }
  async function handleFile(f) {
    try { await readFile(f); go('load'); }
    catch (e) { toast('Could not read that file: ' + e.message, 6000); }
  }

  /* ================= STEP 2: QUALITY CHECK ================= */
  function renderCheck(root) {
    const s = S.series, qc = cached('qc', () => SF.qualityCheck(s));
    const yrs = SF.years(s, S.settings.startMonth, S.settings.minValid / 100);
    const usable = yrs.filter(y => y.usable).length;
    root.innerHTML = `<h1>Check data quality</h1>
      <p class="lead">Before any analysis, look at how complete the record is and whether some values look suspicious. Every later step uses this cleaned record.</p>
      ${about('What is checked here?', `<ul>
        <li><b>Gaps</b> are days with no flow value. Short gaps hardly affect averages, but they break baseflow filters and recession periods, so those steps skip around them.</li>
        <li><b>Flat runs</b> are ${10} or more days in a row with exactly the same non-zero value. Real rivers rarely do this, so a flat run often means a stuck gauge or values that were copied forward.</li>
        <li><b>Spikes</b> are single days that are more than five times both neighbours and in the top 1% of flows. Some are real flash floods; others are typing errors.</li>
        <li><b>Usable years</b> are years with at least ${S.settings.minValid}% of days present. Only these go into yearly results such as floods, low flows and trends.</li></ul>`)}
      <div class="cards">
        ${card('Record', `${(s.n / 365.25).toFixed(1)} years`, `${SF.fmtDay(qc.start)} to ${SF.fmtDay(qc.end)}`)}
        ${card('Days with data', fmt(qc.valid), `of ${fmt(qc.total)} days`)}
        ${card('Missing', `${qc.missingPct.toFixed(1)}%`, `${qc.gaps.length} gaps`, qc.missingPct > 10)}
        ${card('Longest gap', qc.longestGap ? `${qc.longestGap.days} days` : 'None', qc.longestGap ? `from ${SF.fmtDay(qc.longestGap.start)}` : '', qc.longestGap && qc.longestGap.days > 30)}
        ${card('Usable years', `${usable} of ${yrs.length}`, yearsLabel(), usable < 10)}
        ${card('Negative values', fmt(qc.negatives), S.settings.negMissing ? 'treated as missing' : 'kept as they are', qc.negatives > 0)}
        ${card('Zero flow days', fmt(qc.zeros), `${(100 * qc.zeros / Math.max(1, qc.valid)).toFixed(1)}% of days`)}
        ${card('Flat runs', fmt(qc.flats.length), '10 or more equal days', qc.flats.length > 0)}
        ${card('Possible spikes', fmt(qc.spikes.length), 'isolated one-day jumps', qc.spikes.length > 0)}
        ${s.duplicates ? card('Repeated dates', fmt(s.duplicates), 'values were averaged', true) : ''}
        ${s.unreadDates ? card('Unreadable dates', fmt(s.unreadDates), 'those rows were skipped', true) : ''}
      </div>
      ${qc.missing > 0 ? `<div class="note warn">This record has ${fmt(qc.missing)} missing days. You can carry on, since every step here works around gaps. If you want a gap-free record, fill it in <a href="${GAP_FILL_URL}" target="_blank" rel="noopener"><b>Hydro Gap Fill</b></a>: it tests many fill methods on your record and sends the filled record back here.
        <div class="btn-row" style="margin:8px 0 2px"><button class="btn secondary" id="to-gapfill">Send this record to Hydro Gap Fill →</button></div></div>` : `<div class="note good">No missing days. The record is complete.</div>`}
      <h2>Where the data is</h2>
      <div class="plot" id="p-avail"></div>
      <p class="caption">Each cell is one month. Dark blue means the month is complete; light or grey cells have missing days.</p>
      <div id="qc-tables"></div>
      ${nextButton('check')}`;
    // availability heat map
    const sm = S.settings.startMonth, order = Array.from({ length: 12 }, (_, i) => (sm - 1 + i) % 12 + 1);
    const ylab = [], z = [], txt = [];
    for (const g of yrs) {
      const row = [], trow = [];
      for (const m of order) {
        let tot = 0, v = 0;
        for (let i = g.i0; i < g.i1; i++) if (s.month[i] === m) { tot++; if (ok(s.q[i])) v++; }
        row.push(tot ? 100 * v / tot : null); trow.push(tot ? `${v} of ${tot} days` : 'outside the record');
      }
      ylab.push(g.label); z.push(row); txt.push(trow);
    }
    $('#p-avail', root).style.height = Math.max(360, 18 * ylab.length + 120) + 'px';
    plot($('#p-avail', root), 'Data availability', [{
      type: 'heatmap', x: order.map(m => MONTH[m - 1]), y: ylab, z, text: txt, zmin: 0, zmax: 100, xgap: 2, ygap: 2,
      colorscale: [[0, '#f1f1f1'], [0.5, '#9dc8f7'], [0.9, '#338ced'], [1, '#1757ac']],
      colorbar: { title: { text: 'Days with<br>data (%)' }, thickness: 12 },
      hovertemplate: '%{y}, %{x}<br>%{text}<extra></extra>'
    }], { title: { text: 'Data availability by month' }, yaxis: { autorange: 'reversed', type: 'category', showline: false, ticks: '' }, xaxis: { showline: false, ticks: '' }, height: Math.max(360, 18 * ylab.length + 120) });
    const tb = [];
    if (qc.gaps.length) {
      const g = qc.gaps.slice().sort((a, b) => b.days - a.days).slice(0, 25);
      tb.push(`<h2>Largest gaps</h2>` + table(['Start', 'End', 'Days missing'], g.map(x => [SF.fmtDay(x.start), SF.fmtDay(x.end), x.days])));
    }
    if (qc.flats.length) tb.push(`<h2>Flat runs</h2>` + table(['Start', 'End', 'Days', `Repeated value (${U()})`], qc.flats.map(x => [SF.fmtDay(x.start), SF.fmtDay(x.end), x.days, fmt(x.value)])));
    if (qc.spikes.length) tb.push(`<h2>Possible spikes</h2>` + table(['Date', `Flow (${U()})`, 'Day before', 'Day after'], qc.spikes.map(x => [SF.fmtDay(x.day), fmt(x.value), fmt(x.before), fmt(x.after)])));
    $('#qc-tables', root).innerHTML = tb.join('');
    const tg = $('#to-gapfill', root); if (tg) tg.onclick = sendToGapFill;
    wireNext(root);
  }

  /* ================= STEP 3: LOOK ================= */
  function renderLook(root) {
    const s = S.series, o = S.opts.look, hasRain = !!s.p;
    root.innerHTML = `<h1>Look at the data</h1>
      <p class="lead">Always look at the record before trusting any number. These charts show the whole record, the average year and the year-to-year changes.</p>
      ${about('How to read these charts', `<ul>
        <li><b>Hydrograph:</b> flow against time. Drag to zoom into a season; double-click to zoom out. A log scale makes low flows visible.</li>
        <li><b>Flow calendar:</b> each row is a year and each column a day of the year. The colour shows flow, so wet and dry years stand out at once.</li>
        <li><b>Monthly flow:</b> each box shows the spread of one month's average flow across all years. The line in the box is the middle (median) year.</li></ul>`)}
      <div class="controls"><label class="field check"><input type="checkbox" id="log" ${o.log ? 'checked' : ''}><span>Log scale for flow</span></label></div>
      <div class="plot tall" id="p-hyd"></div>
      <p class="caption">${hasRain ? 'Rainfall is drawn hanging from the top panel; flow is in the lower panel.' : 'Add a rainfall column on the first step to see rainfall above the hydrograph.'}</p>
      <div class="plot" id="p-cal"></div>
      <div class="grid2"><div class="plot" id="p-month"></div><div class="plot" id="p-annual"></div></div>
      ${nextButton('look')}`;
    $('#log', root).onchange = e => { o.log = e.target.checked; go('look'); };
    const flowTrace = { type: 'scattergl', mode: 'lines', x: S.dates, y: nullify(s.q).map(v => o.log && v !== null && v <= 0 ? null : v), name: 'Flow', line: { color: C[0], width: 1.2 }, hovertemplate: '%{x}<br>%{y:.3~f} ' + U() + '<extra></extra>' };
    const data = [flowTrace];
    const L = { title: { text: 'Hydrograph' }, showlegend: false, yaxis: { title: { text: flowTitle() }, type: o.log ? 'log' : 'linear' }, xaxis: { type: 'date', rangeslider: { visible: false } } };
    if (hasRain) {
      data.push({ type: 'bar', x: S.dates, y: nullify(s.p), name: 'Rainfall', yaxis: 'y2', marker: { color: '#6aabf1' }, hovertemplate: '%{x}<br>%{y:.1f} mm<extra></extra>' });
      L.yaxis.domain = [0, 0.66];
      L.yaxis2 = { ...AX, domain: [0.72, 1], autorange: 'reversed', title: { text: 'Rainfall (mm/day)' } };
      L.bargap = 0;
    }
    plot($('#p-hyd', root), 'Hydrograph', data, L);

    // flow calendar
    const yrs = [...new Set(Array.from(s.year))];
    const z = yrs.map(() => new Array(366).fill(null)), cd = yrs.map(() => new Array(366).fill(''));
    for (let i = 0; i < s.n; i++) {
      const r = s.year[i] - yrs[0], c = s.doy[i] - 1;
      if (ok(s.q[i]) && s.q[i] > 0) { z[r][c] = Math.log10(s.q[i]); cd[r][c] = fmt(s.q[i]) + ' ' + U(); }
    }
    const fin = SF.finite(z.flat());
    const lo = Math.floor(SF.quantile(fin, 0.01)), hi = Math.ceil(SF.quantile(fin, 0.999));
    const tv = []; for (let k = lo; k <= hi; k++) tv.push(k);
    const monthStarts = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];
    $('#p-cal', root).style.height = Math.max(380, 11 * yrs.length + 130) + 'px';
    plot($('#p-cal', root), 'Flow calendar', [{
      type: 'heatmap', x: Array.from({ length: 366 }, (_, i) => i + 1), y: yrs, z, customdata: cd, zmin: lo, zmax: hi,
      colorscale: [[0, '#f2f8ff'], [0.25, '#b6d5f8'], [0.5, '#519ced'], [0.75, '#1b64be'], [1, '#0e3d7e']],
      colorbar: { title: { text: flowTitle() }, tickvals: tv, ticktext: tv.map(k => fmt(Math.pow(10, k))), thickness: 12 },
      hovertemplate: 'Year %{y}, day %{x}<br>%{customdata}<extra></extra>'
    }], { title: { text: 'Flow calendar (colour = flow, log scale)' }, xaxis: { tickvals: monthStarts, ticktext: MONTH, showline: false }, yaxis: { autorange: 'reversed', showline: false, dtick: yrs.length > 40 ? 5 : yrs.length > 15 ? 2 : 1 } });

    // monthly boxes
    const sm = S.settings.startMonth, order = Array.from({ length: 12 }, (_, i) => (sm - 1 + i) % 12 + 1);
    const mx = [], my = [], key = new Map();
    for (let i = 0; i < s.n; i++) {
      const k = s.year[i] * 100 + s.month[i];
      let e = key.get(k); if (!e) { e = { m: s.month[i], y: s.year[i], sum: 0, v: 0, t: 0 }; key.set(k, e); }
      e.t++; if (ok(s.q[i])) { e.sum += s.q[i]; e.v++; }
    }
    for (const e of key.values()) if (e.v >= 0.8 * new Date(Date.UTC(e.y, e.m, 0)).getUTCDate()) { mx.push(MONTH[e.m - 1]); my.push(e.sum / e.v); }
    plot($('#p-month', root), 'Monthly flow', [{ type: 'box', x: mx, y: my, marker: { color: C[0], size: 4 }, line: { width: 1.5 }, fillcolor: 'rgba(37,125,224,0.15)', boxpoints: 'outliers', name: 'Monthly mean flow', hovertemplate: '%{x}: %{y:.3~f}<extra></extra>' }],
      { title: { text: 'Monthly mean flow across years' }, showlegend: false, xaxis: { categoryorder: 'array', categoryarray: order.map(m => MONTH[m - 1]) }, yaxis: { title: { text: flowTitle() }, type: o.log ? 'log' : 'linear' } });

    const an = cached('annualMean', () => SF.annualMean(s, S.settings.startMonth, S.settings.minValid / 100));
    const am = SF.mean(an.map(a => a.value));
    plot($('#p-annual', root), 'Annual mean flow', [{ type: 'bar', x: an.map(a => a.label), y: an.map(a => a.value), marker: { color: C[0] }, name: 'Annual mean', hovertemplate: '%{x}: %{y:.3~f} ' + U() + '<extra></extra>' },
      { type: 'scatter', mode: 'lines', x: [an[0]?.label, an[an.length - 1]?.label], y: [am, am], line: { color: '#191919', width: 1.5, dash: 'dash' }, name: 'Long-term mean', hoverinfo: 'skip' }],
      { title: { text: `Annual mean flow (${S.settings.startMonth === 1 ? 'calendar' : 'water'} years)` }, showlegend: true, yaxis: { title: { text: flowTitle() } }, xaxis: { type: 'category', tickangle: -45 }, bargap: 0.25 });
    wireNext(root);
  }

  /* ================= STEP 4: FDC ================= */
  function renderFDC(root) {
    const s = S.series, o = S.opts.fdc;
    const sorted = cached('sorted', () => SF.sortedAsc(s.q));
    const fy = s.year[0], ly = s.year[s.n - 1];
    root.innerHTML = `<h1>Flow duration curve</h1>
      <p class="lead">The flow duration curve (FDC) shows how often each flow is reached or exceeded. It is the quickest summary of a river's whole flow regime in one picture.</p>
      ${about('How to read a flow duration curve', `<p>All daily flows are sorted from highest to lowest. The x-axis shows the percentage of days a flow is equalled or exceeded.</p>
        <ul><li><b>Q5</b> is the flow exceeded only 5% of the time, a high flow. <b>Q95</b> is the flow exceeded 95% of the time, a low flow. People often mix these up: a bigger number after Q means a smaller flow.</li>
        <li>A <b>steep</b> curve means a flashy river whose flow comes mostly in short floods. A <b>flat</b> curve means steady flow from groundwater, lakes or snow.</li>
        <li>The <b>FDC slope</b> between the 33% and 66% points measures this steepness (Sawicz et al., 2011). Higher means flashier.</li></ul>`)}
      <div class="controls">
        <label class="field check"><input type="checkbox" id="log" ${o.log ? 'checked' : ''}><span>Log scale for flow</span></label>
        <label class="field check"><input type="checkbox" id="cmp" ${o.compare ? 'checked' : ''}><span>Compare two periods</span></label>
        ${o.compare ? `<label class="field"><span>Period A</span><span style="font-weight:400"><input type="number" id="a0" value="${o.a0}" min="${fy}" max="${ly}" style="width:90px"> to <input type="number" id="a1" value="${o.a1}" min="${fy}" max="${ly}" style="width:90px"></span></label>
        <label class="field"><span>Period B</span><span style="font-weight:400"><input type="number" id="b0" value="${o.b0}" min="${fy}" max="${ly}" style="width:90px"> to <input type="number" id="b1" value="${o.b1}" min="${fy}" max="${ly}" style="width:90px"></span></label>` : ''}
      </div>
      <div class="plot tall" id="p-fdc"></div>
      <div id="fdc-table"></div>
      ${nextButton('fdc')}`;
    $('#log', root).onchange = e => { o.log = e.target.checked; go('fdc'); };
    $('#cmp', root).onchange = e => { o.compare = e.target.checked; go('fdc'); };
    ['a0', 'a1', 'b0', 'b1'].forEach(k => { const e = $('#' + k, root); if (e) e.onchange = () => { o[k] = parseInt(e.value); go('fdc'); }; });

    const sets = [{ name: 'Whole record', q: s.q, color: C[0] }];
    if (o.compare) {
      const pick = (y0, y1) => s.q.map((v, i) => s.year[i] >= y0 && s.year[i] <= y1 ? v : NaN);
      sets.push({ name: `Period A (${o.a0} to ${o.a1})`, q: pick(o.a0, o.a1), color: C[1] });
      sets.push({ name: `Period B (${o.b0} to ${o.b1})`, q: pick(o.b0, o.b1), color: C[2] });
    }
    const data = sets.map((st, k) => {
      const f = SF.fdc(st.q);
      return { type: 'scatter', mode: 'lines', x: f.exceedance, y: f.flow.map(v => o.log && v <= 0 ? null : v), name: st.name, line: { color: st.color, width: k ? 2 : 2.5, dash: k ? 'solid' : 'solid' }, hovertemplate: `${st.name}<br>Exceeded %{x:.1f}% of the time<br>%{y:.3~f} ${U()}<extra></extra>` };
    });
    const marks = [5, 50, 95].map(x => ({ x, y: SF.flowExceeded(sorted, x) }));
    data.push({ type: 'scatter', mode: 'markers+text', x: marks.map(m => m.x), y: marks.map(m => m.y), text: marks.map(m => `Q${m.x}`), textposition: 'top right', marker: { color: '#191919', size: 8 }, name: 'Q5, Q50, Q95', showlegend: false, hovertemplate: 'Q%{x}: %{y:.3~f} ' + U() + '<extra></extra>' });
    plot($('#p-fdc', root), 'Flow duration curve', data, { title: { text: 'Flow duration curve' }, showlegend: sets.length > 1, xaxis: { title: { text: 'Percentage of time flow is equalled or exceeded (%)' }, range: [0, 100], dtick: 10 }, yaxis: { title: { text: flowTitle() }, type: o.log ? 'log' : 'linear' } });

    const ex = [1, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 99];
    const cols = sets.map(st => SF.sortedAsc(st.q));
    const rows = ex.map(x => [`Q${x}`, `${x}%`, ...cols.map(c => fmt(SF.flowExceeded(c, x)))]);
    rows.push(['FDC slope', 'between 33% and 66%', ...cols.map(c => fmt(SF.fdcSlope(c), 2))]);
    $('#fdc-table', root).innerHTML = `<h2>Flow exceeded for a given percentage of time (${U()})</h2>` + table(['Flow', 'Exceeded', ...sets.map(st => st.name)], rows);
    wireNext(root);
  }

  /* ================= STEP 5: BASEFLOW ================= */
  function baseflowAll() {
    const o = S.opts.baseflow, s = S.series;
    return cached('bf' + JSON.stringify(o), () => ({
      lh: SF.baseflow(s.q, 'lh', { alpha: o.lhAlpha }),
      eckhardt: SF.baseflow(s.q, 'eckhardt', { alpha: o.eAlpha, bfiMax: o.bfiMax }),
      ukih: SF.baseflow(s.q, 'ukih')
    }));
  }
  const BF_NAMES = { lh: 'Lyne–Hollick', eckhardt: 'Eckhardt', ukih: 'UKIH (smoothed minima)' };
  function renderBaseflow(root) {
    const s = S.series, o = S.opts.baseflow, bf = baseflowAll();
    root.innerHTML = `<h1>Baseflow</h1>
      <p class="lead">Baseflow is the slow, steady part of river flow that comes from groundwater. The rest, called quickflow, is the fast response to rain. Three common filters split the hydrograph into these two parts.</p>
      ${about('How the three methods work', `<ul>
        <li><b>Lyne–Hollick</b> is a digital filter that treats quickflow as the high-frequency part of the signal. It runs forwards, backwards and forwards again. The setting α = 0.925 is the standard used in CAMELS datasets.</li>
        <li><b>Eckhardt</b> adds a physical idea: the largest share of baseflow the aquifer can give (BFImax). Typical values are 0.80 for perennial rivers on porous aquifers, 0.50 for ephemeral rivers on porous aquifers, and 0.25 for perennial rivers on hard rock, which suits much of peninsular India.</li>
        <li><b>UKIH</b> (Institute of Hydrology, 1980) takes the lowest flow in each 5-day block and joins the “turning points” with straight lines.</li>
        <li>The <b>Baseflow Index (BFI)</b> is total baseflow divided by total flow. Near 1 means mostly groundwater; near 0 means mostly storm runoff.</li></ul>
        <p>The methods give different numbers because baseflow cannot be measured directly. Quote the method and its settings with every BFI you report.</p>`)}
      <div class="controls">
        <label class="field"><span>Lyne–Hollick α</span><input type="number" id="lha" step="0.005" min="0.5" max="0.999" value="${o.lhAlpha}"></label>
        <label class="field"><span>Eckhardt α</span><input type="number" id="ea" step="0.005" min="0.5" max="0.999" value="${o.eAlpha}"><small>Recession constant (daily)</small></label>
        <label class="field"><span>Eckhardt BFImax</span><select id="bmax">
          <option value="0.8" ${o.bfiMax === 0.8 ? 'selected' : ''}>0.80 perennial, porous aquifer</option>
          <option value="0.5" ${o.bfiMax === 0.5 ? 'selected' : ''}>0.50 ephemeral, porous aquifer</option>
          <option value="0.25" ${o.bfiMax === 0.25 ? 'selected' : ''}>0.25 perennial, hard rock</option></select></label>
      </div>
      <div class="cards">${Object.keys(bf).map(k => card(`BFI, ${BF_NAMES[k]}`, fmt(SF.bfi(s.q, bf[k]), 2), k === 'lh' ? `α = ${o.lhAlpha}` : k === 'eckhardt' ? `α = ${o.eAlpha}, BFImax = ${o.bfiMax}` : '5-day blocks, factor 0.9')).join('')}</div>
      <div class="plot tall" id="p-bf"></div>
      <p class="caption">Zoomed to the last three years. Drag on the chart to look at any period; double-click to see the whole record. Baseflow is not drawn across gaps or in stretches shorter than 30 days.</p>
      <div class="plot" id="p-bfi"></div>
      ${nextButton('baseflow')}`;
    $('#lha', root).onchange = e => { o.lhAlpha = +e.target.value || 0.925; go('baseflow'); };
    $('#ea', root).onchange = e => { o.eAlpha = +e.target.value || 0.98; go('baseflow'); };
    $('#bmax', root).onchange = e => { o.bfiMax = +e.target.value; go('baseflow'); };
    const end = S.dates[s.n - 1], startShow = S.dates[Math.max(0, s.n - 3 * 365)];
    plot($('#p-bf', root), 'Baseflow separation', [
      { type: 'scattergl', mode: 'lines', x: S.dates, y: nullify(s.q), name: 'Total flow', line: { color: '#191919', width: 1.3 }, hovertemplate: '%{y:.3~f}<extra>Total flow</extra>' },
      ...Object.keys(bf).map((k, i) => ({ type: 'scattergl', mode: 'lines', x: S.dates, y: nullify(bf[k]), name: BF_NAMES[k], line: { color: C[i], width: 2 }, hovertemplate: '%{y:.3~f}<extra>' + BF_NAMES[k] + '</extra>' }))
    ], { title: { text: 'Total flow and baseflow' }, hovermode: 'x unified', xaxis: { type: 'date', range: [startShow, end] }, yaxis: { title: { text: flowTitle() }, range: [0, 1.05 * Math.max(...SF.finite(s.q.slice(Math.max(0, s.n - 3 * 365))))] } });
    const yrs = SF.years(s, S.settings.startMonth, S.settings.minValid / 100).filter(g => g.usable);
    plot($('#p-bfi', root), 'Baseflow index by year', Object.keys(bf).map((k, i) => ({
      type: 'scatter', mode: 'lines+markers', x: yrs.map(g => g.label), y: yrs.map(g => { const v = SF.bfi(s.q.slice(g.i0, g.i1), bf[k].slice(g.i0, g.i1)); return ok(v) ? v : null; }),
      name: BF_NAMES[k], line: { color: C[i], width: 2 }, marker: { size: 8, line: { color: '#fff', width: 2 } }, hovertemplate: '%{x}: %{y:.2f}<extra>' + BF_NAMES[k] + '</extra>'
    })), { title: { text: 'Baseflow index by year' }, xaxis: { type: 'category', tickangle: -45 }, yaxis: { title: { text: 'Baseflow index' }, range: [0, 1] } });
    wireNext(root);
  }

  /* ================= STEP 6: RECESSION ================= */
  function recessionResult() {
    const o = S.opts.recession;
    return cached('rec' + JSON.stringify(o), () => SF.recession(S.series, o));
  }
  function renderRecession(root) {
    const o = S.opts.recession, r = recessionResult();
    root.innerHTML = `<h1>Recession</h1>
      <p class="lead">After rain stops, a river slowly drains its stored water. How fast the flow falls tells us about the catchment's storage, mostly its groundwater.</p>
      ${about('What is calculated here?', `<ul>
        <li>The app finds <b>recession periods</b>: days where flow falls every day for at least ${o.minLen} days, inside the months you choose. The first ${o.skip} days after each peak are dropped because they still carry quickflow.</li>
        <li><b>−dQ/dt against Q</b> (Brutsaert and Nieber, 1977): for each pair of days, how much the flow fell against how big it was. On log axes the points form a band, and a straight line through them gives <b>−dQ/dt = a·Q<sup>b</sup></b>. When b = 1 the catchment drains like a simple linear reservoir; b above 1 means it slows down more as it empties.</li>
        <li><b>Master recession curve:</b> all recession periods are slid along the time axis until they join up into one long curve (the matching-strip method). Its fitted exponential Q = Q₀·e<sup>−t/K</sup> gives the <b>recession constant K</b> in days: the time for flow to fall to about 37% of its starting value.</li>
        <li><b>Daily recession factor k</b> is the median of Q(tomorrow) ÷ Q(today) on recession days. K = −1 / ln(k).</li></ul>
        <p>In India, dry-season months (October to May) give the cleanest recessions, because monsoon rain keeps interrupting them.</p>`)}
      <div class="controls">
        <div class="field"><span>Months to use</span><div class="months" id="months">${MONTH.map((m, i) => `<label class="${o.months.includes(i + 1) ? 'on' : ''}"><input type="checkbox" value="${i + 1}" ${o.months.includes(i + 1) ? 'checked' : ''}>${m}</label>`).join('')}</div></div>
        <label class="field"><span>Minimum length (days)</span><input type="number" id="minlen" min="3" max="30" value="${o.minLen}"></label>
        <label class="field"><span>Days dropped after peak</span><input type="number" id="skip" min="0" max="10" value="${o.skip}"></label>
      </div>
      <div class="cards">
        ${card('Recession periods', fmt(r.count), `${fmt(r.X.length)} day pairs`, r.count < 10)}
        ${card('Exponent b', fmt(r.b, 2), 'in −dQ/dt = a·Qᵇ')}
        ${card('Coefficient a', ok(r.a) ? Number(r.a.toPrecision(3)).toString() : '–', `units depend on b`)}
        ${card('R²', fmt(r.r2, 2), 'of the log–log fit')}
        ${card('Recession constant K', r.master ? fmt(r.master.K, 1) + ' days' : '–', 'from master curve')}
        ${card('Daily factor k', fmt(r.k, 3), `K = ${fmt(r.K, 1)} days`)}
      </div>
      ${r.count < 10 ? '<div class="note warn">Fewer than 10 recession periods were found. Try adding more months or lowering the minimum length.</div>' : ''}
      <div class="grid2"><div class="plot" id="p-bn"></div><div class="plot" id="p-mrc"></div></div>
      ${nextButton('recession')}`;
    root.querySelectorAll('#months input').forEach(c => c.onchange = () => {
      o.months = [...root.querySelectorAll('#months input')].filter(x => x.checked).map(x => +x.value);
      if (!o.months.length) o.months = [1]; go('recession');
    });
    $('#minlen', root).onchange = e => { o.minLen = Math.max(3, +e.target.value || 5); go('recession'); };
    $('#skip', root).onchange = e => { o.skip = Math.max(0, +e.target.value || 0); go('recession'); };
    if (r.X.length) {
      const xs = SF.sortedAsc(r.X), x0 = xs[0], x1 = xs[xs.length - 1];
      const fitX = Array.from({ length: 40 }, (_, i) => x0 * Math.pow(x1 / x0, i / 39));
      plot($('#p-bn', root), 'Recession rate against flow', [
        { type: 'scattergl', mode: 'markers', x: r.X, y: r.Y, name: 'Day pairs', marker: { color: 'rgba(37,125,224,0.35)', size: 5 }, hovertemplate: 'Q %{x:.3~f}<br>−dQ/dt %{y:.3~f}<extra></extra>' },
        ...(ok(r.b) ? [{ type: 'scatter', mode: 'lines', x: fitX, y: fitX.map(x => r.a * Math.pow(x, r.b)), name: `Fit: b = ${r.b.toFixed(2)}`, line: { color: C[1], width: 2.5 } }] : [])
      ], { title: { text: '−dQ/dt against Q' }, xaxis: { type: 'log', title: { text: flowTitle() } }, yaxis: { type: 'log', title: { text: `−dQ/dt (${U()} per day)` } } });
    }
    if (r.master) {
      const m = r.master, tt = Array.from({ length: 60 }, (_, i) => m.tMax * i / 59);
      plot($('#p-mrc', root), 'Master recession curve', [
        { type: 'scattergl', mode: 'markers', x: m.points.map(p => p.t), y: m.points.map(p => p.q), name: 'Recession periods (shifted)', marker: { color: 'rgba(120,120,120,0.35)', size: 4 }, hovertemplate: 'day %{x:.0f}: %{y:.3~f}<extra></extra>' },
        { type: 'scatter', mode: 'lines', x: tt, y: tt.map(t => m.Q0 * Math.exp(-t / m.K)), name: `Q = Q₀·e^(−t/K), K = ${m.K.toFixed(1)} days`, line: { color: C[0], width: 2.5 } }
      ], { title: { text: 'Master recession curve' }, xaxis: { title: { text: 'Time on the master curve (days)' } }, yaxis: { type: 'log', title: { text: flowTitle() } } });
    }
    wireNext(root);
  }

  /* ================= STEP 7: FLOODS ================= */
  function floodResult() {
    const s = S.series;
    return cached('flood', () => {
      const am = SF.annualMax(s, S.settings.startMonth, S.settings.minValid / 100);
      return { am, fa: am.length >= 5 ? SF.frequencyAnalysis(am.map(a => a.value)) : null };
    });
  }
  const gumbelY = F => -Math.log(-Math.log(F));
  function renderFloods(root) {
    const o = S.opts.floods, { am, fa } = floodResult();
    const head = `<h1>Floods</h1>
      <p class="lead">Flood frequency analysis estimates how big a flood is expected once in T years on average, called the T-year flood. It uses the largest flow of each year.</p>`;
    if (!fa) { root.innerHTML = head + `<div class="note warn">Only ${am.length} usable years were found. At least 5 are needed, and 20 or more for trustworthy results.</div>` + nextButton('floods'); wireNext(root); return; }
    const band = o.band === 'best' ? fa.best : o.band;
    const T = Math.max(1.01, +o.T || 100);
    root.innerHTML = head + `
      ${about('How flood frequency analysis works', `<ul>
        <li>The <b>annual maximum series</b> takes the single highest daily flow from each ${yearsLabel().replace(/s \(/, ' (')}. Years with less than ${S.settings.minValid}% data are left out, since their real peak may be missing.</li>
        <li>Four standard distributions are fitted: <b>Gumbel</b> and <b>GEV</b> by L-moments (Hosking and Wallis, 1997), <b>Log-Pearson Type III</b> by moments of log flows (as in US Bulletin 17B), and the <b>two-parameter Log-normal</b>.</li>
        <li>The <b>return period</b> T means a flood this large is exceeded on average once in T years. So a 100-year flood has a 1% chance of being exceeded in any one year.</li>
        <li>The shaded <b>95% confidence band</b> comes from refitting the distribution to 500 resampled versions of your data (bootstrap). A wide band means the record is too short to pin the value down.</li>
        <li>The <b>KS distance</b> measures the biggest gap between the fitted curve and the data. Smaller is better; values below ${fa.ksCritical.toFixed(2)} pass the Kolmogorov–Smirnov test at 5%.</li>
        <li>These are <b>daily mean</b> flows. The instantaneous peak of a flood is higher, especially in small, fast catchments.</li></ul>`)}
      ${fa.n < 20 ? `<div class="note warn">Only ${fa.n} years of annual maxima. Estimates beyond about ${2 * fa.n} years are very uncertain.</div>` : ''}
      <div class="controls">
        <div class="field"><span>Distributions to draw</span><div class="months" id="dists">${Object.keys(fa.fits).map(k => `<label class="${o.show.includes(k) ? 'on' : ''}"><input type="checkbox" value="${k}" ${o.show.includes(k) ? 'checked' : ''}>${fa.fits[k].name}</label>`).join('')}</div></div>
        <label class="field"><span>Confidence band for</span><select id="band"><option value="best" ${o.band === 'best' ? 'selected' : ''}>Best fit (${fa.fits[fa.best].name})</option>${Object.keys(fa.fits).map(k => `<option value="${k}" ${o.band === k ? 'selected' : ''}>${fa.fits[k].name}</option>`).join('')}</select></label>
        <label class="field"><span>Flood for return period (years)</span><input type="number" id="T" min="1.01" step="any" value="${T}"></label>
      </div>
      <div class="cards">${Object.keys(fa.fits).map(k => card(`${T}-year flood, ${fa.fits[k].name}`, `${fmt(fa.fits[k].fit.quantile(1 - 1 / T))}`, `${U()}${k === fa.best ? ' · best fit' : ''}`)).join('')}</div>
      <div class="plot tall" id="p-ffa"></div>
      <p class="caption">Dots are the observed annual maxima at Gringorten plotting positions. The x-axis is the Gumbel reduced variate, which turns a Gumbel distribution into a straight line.</p>
      <h2>Flood estimates (${U()})</h2><div id="ffa-table"></div>
      <h2>How well each distribution fits</h2><div id="gof-table"></div>
      <div class="plot short" id="p-am"></div>
      ${nextButton('floods')}`;
    root.querySelectorAll('#dists input').forEach(c => c.onchange = () => { o.show = [...root.querySelectorAll('#dists input')].filter(x => x.checked).map(x => x.value); go('floods'); });
    $('#band', root).onchange = e => { o.band = e.target.value; go('floods'); };
    $('#T', root).onchange = e => { o.T = Math.max(1.01, +e.target.value || 100); go('floods'); };

    const pp = SF.plottingPositions(am.map(a => a.value));
    const Fs = []; for (let y = -1.6; y <= gumbelY(1 - 1 / 1000) + 0.01; y += 0.05) Fs.push(Math.exp(-Math.exp(-y)));
    const keys = Object.keys(fa.fits);
    const data = [];
    const bb = fa.fits[band];
    const by = fa.returnPeriods.map(t => gumbelY(1 - 1 / t));
    data.push({ type: 'scatter', mode: 'lines', x: by, y: bb.upper, line: { width: 0 }, showlegend: false, hoverinfo: 'skip' });
    data.push({ type: 'scatter', mode: 'lines', x: by, y: bb.lower, fill: 'tonexty', fillcolor: 'rgba(120,120,120,0.15)', line: { width: 0 }, name: `95% band, ${bb.name}`, hoverinfo: 'skip' });
    keys.forEach((k, i) => {
      if (!o.show.includes(k)) return;
      const f = fa.fits[k].fit;
      data.push({ type: 'scatter', mode: 'lines', x: Fs.map(gumbelY), y: Fs.map(F => f.quantile(F)), name: fa.fits[k].name + (k === fa.best ? ' (best)' : ''), line: { color: C[i], width: 2 },
        customdata: Fs.map(F => 1 / (1 - F)), hovertemplate: `${fa.fits[k].name}<br>T = %{customdata:.0f} years<br>%{y:.4~f} ${U()}<extra></extra>` });
    });
    data.push({ type: 'scatter', mode: 'markers', x: pp.map(p => gumbelY(p.F)), y: pp.map(p => p.value), name: 'Observed annual maxima', marker: { color: '#191919', size: 8, line: { color: '#fff', width: 1.5 } },
      customdata: pp.map(p => 1 / (1 - p.F)), hovertemplate: 'T ≈ %{customdata:.1f} years<br>%{y:.4~f} ' + U() + '<extra></extra>' });
    const tTicks = [1.1, 2, 5, 10, 25, 50, 100, 200, 500, 1000];
    plot($('#p-ffa', root), 'Flood frequency', data, {
      title: { text: 'Flood frequency curve' },
      xaxis: { title: { text: 'Return period (years)' }, tickvals: tTicks.map(t => gumbelY(1 - 1 / t)), ticktext: tTicks.map(String), range: [-1.7, gumbelY(1 - 1 / 1000) + 0.1] },
      yaxis: { title: { text: `Annual maximum daily flow (${U()})` } }
    });
    const rows = fa.returnPeriods.map((t, j) => [`${t}`, `${(100 / t).toFixed(t >= 100 ? 1 : 0)}%`, ...keys.map(k => `${fmt(fa.fits[k].quantiles[j])} <span style="color:#888">(${fmt(fa.fits[k].lower[j])} to ${fmt(fa.fits[k].upper[j])})</span>`)]);
    $('#ffa-table', root).innerHTML = table(['Return period (years)', 'Chance in any year', ...keys.map(k => fa.fits[k].name)], rows) + '<p class="caption">Numbers in brackets are the 95% confidence range from 500 bootstrap resamples.</p>';
    $('#gof-table', root).innerHTML = table(['Distribution', 'KS distance', `Passes KS test at 5% (critical ${fa.ksCritical.toFixed(3)})`, 'Rank', 'Parameters'],
      fa.ranked.map((k, i) => [fa.fits[k].name + (i === 0 ? ' <span class="tag best">best</span>' : ''), fa.fits[k].ks.toFixed(3), fa.fits[k].ks < fa.ksCritical ? 'Yes' : 'No', i + 1,
        Object.entries(fa.fits[k].params).map(([n, v]) => `${n} ${fmt(v, Math.abs(v) < 10 ? 3 : 1)}`).join(', ')]), { textCols: [4] });
    plot($('#p-am', root), 'Annual maximum series', [{ type: 'bar', x: am.map(a => a.label), y: am.map(a => a.value), marker: { color: C[0] }, customdata: am.map(a => SF.fmtDay(a.day)), hovertemplate: '%{x}<br>%{y:.4~f} ' + U() + ' on %{customdata}<extra></extra>' }],
      { title: { text: 'Annual maximum daily flow' }, xaxis: { type: 'category', tickangle: -45 }, yaxis: { title: { text: flowTitle() } }, bargap: 0.25 });
    wireNext(root);
  }

  /* ================= STEP 8: LOW FLOWS & DROUGHTS ================= */
  function lowResult() {
    const o = S.opts.low, s = S.series;
    return cached('low' + JSON.stringify(o), () => {
      const mins = SF.annualMinMoving(s, o.window, S.settings.startMonth, S.settings.minValid / 100);
      const x = mins.map(m => m.value);
      return {
        mins,
        q2: x.length >= 5 ? SF.lowFlowQuantile(x, 0.5) : NaN,
        q10: x.length >= 5 ? SF.lowFlowQuantile(x, 0.1) : NaN,
        q20: x.length >= 5 ? SF.lowFlowQuantile(x, 0.05) : NaN,
        dr: SF.droughts(s, { exceedance: o.exceedance, pool: o.pool, minDuration: o.minDuration, toVolume })
      };
    });
  }
  function renderLow(root) {
    const s = S.series, o = S.opts.low, r = lowResult(), ev = r.dr.events, w = o.window;
    const totalDef = SF.sum(ev.map(e => e.deficit));
    root.innerHTML = `<h1>Low flows and droughts</h1>
      <p class="lead">Low flows decide how much water is available in the dry season for drinking water, irrigation and river health. Here the app looks at the lowest flows of each year and at drought spells below a threshold.</p>
      ${about('What these numbers mean', `<ul>
        <li><b>${w}-day minimum flow</b> is the lowest average flow over any ${w} days in a row in each year. Averaging over several days removes one-day oddities.</li>
        <li><b>${w}Q10</b> is the ${w}-day low flow expected once in 10 years: in any one year there is a 10% chance the flow drops lower. It is widely used for setting minimum environmental flows and pollution discharge limits. ${w}Q2 is the typical yearly low flow. Both are fitted with Log-Pearson Type III; years with zero flow are handled separately.</li>
        <li><b>Drought events</b> use the threshold level method: a drought starts when flow drops below a fixed threshold, here Q${o.exceedance}, the flow exceeded ${o.exceedance}% of the time. Spells less than ${o.pool} days apart are joined into one event, and events shorter than ${o.minDuration} days are ignored.</li>
        <li>The <b>deficit volume</b> is the water “missing” below the threshold during the event, in ${deficitUnit()}.</li></ul>`)}
      <div class="controls">
        <label class="field"><span>Low flow duration</span><select id="win">${[1, 7, 14, 30].map(d => `<option value="${d}" ${d === w ? 'selected' : ''}>${d}-day</option>`).join('')}</select></label>
        <label class="field"><span>Drought threshold</span><select id="thr">${[70, 75, 80, 85, 90, 95].map(x => `<option value="${x}" ${x === o.exceedance ? 'selected' : ''}>Q${x} (exceeded ${x}% of the time)</option>`).join('')}</select></label>
        <label class="field"><span>Join spells closer than (days)</span><input type="number" id="pool" min="0" max="30" value="${o.pool}"></label>
        <label class="field"><span>Minimum event length (days)</span><input type="number" id="mind" min="1" max="60" value="${o.minDuration}"></label>
      </div>
      <div class="cards">
        ${card(`${w}Q2`, fmt(r.q2), `${U()}, typical yearly low`)}
        ${card(`${w}Q10`, fmt(r.q10), `${U()}, 1-in-10-year low`)}
        ${card(`${w}Q20`, fmt(r.q20), `${U()}, 1-in-20-year low`)}
        ${card(`Lowest ${w}-day flow`, fmt(Math.min(...r.mins.map(m => m.value))), r.mins.length ? r.mins.reduce((a, b) => (b.value < a.value ? b : a)).label : '')}
        ${card('Drought threshold', fmt(r.dr.threshold), `${U()} (Q${o.exceedance})`)}
        ${card('Drought events', fmt(ev.length), `mean length ${fmt(SF.mean(ev.map(e => e.duration)), 0)} days`)}
        ${card('Largest deficit', ev.length ? fmt(Math.max(...ev.map(e => e.deficit))) : '–', deficitUnit())}
      </div>
      <div class="plot short" id="p-min"></div>
      <div class="plot tall" id="p-dr"></div>
      <p class="caption">Shaded bands mark drought events. Zoomed to the last five years; double-click to see the whole record.</p>
      <div class="plot short" id="p-ev"></div>
      <h2>Largest drought events</h2><div id="ev-table"></div>
      ${nextButton('low')}`;
    $('#win', root).onchange = e => { o.window = +e.target.value; go('low'); };
    $('#thr', root).onchange = e => { o.exceedance = +e.target.value; go('low'); };
    $('#pool', root).onchange = e => { o.pool = Math.max(0, +e.target.value || 0); go('low'); };
    $('#mind', root).onchange = e => { o.minDuration = Math.max(1, +e.target.value || 1); go('low'); };
    plot($('#p-min', root), `Annual ${w}-day minimum flow`, [
      { type: 'bar', x: r.mins.map(m => m.label), y: r.mins.map(m => m.value), marker: { color: C[2] }, name: `${w}-day minimum`, customdata: r.mins.map(m => SF.fmtDay(m.day)), hovertemplate: '%{x}<br>%{y:.4~f} ' + U() + ', ending %{customdata}<extra></extra>' },
      ...(ok(r.q10) ? [{ type: 'scatter', mode: 'lines', x: [r.mins[0].label, r.mins[r.mins.length - 1].label], y: [r.q10, r.q10], name: `${w}Q10`, line: { color: '#191919', dash: 'dash', width: 1.5 } }] : [])
    ], { title: { text: `Annual ${w}-day minimum flow` }, xaxis: { type: 'category', tickangle: -45 }, yaxis: { title: { text: flowTitle() } }, bargap: 0.25 });
    const shapes = ev.map(e => ({ type: 'rect', xref: 'x', yref: 'paper', x0: SF.fmtDay(e.start), x1: SF.fmtDay(e.end + 1), y0: 0, y1: 1, fillcolor: 'rgba(244,114,48,0.16)', line: { width: 0 }, layer: 'below' }));
    plot($('#p-dr', root), 'Flow and drought threshold', [
      { type: 'scattergl', mode: 'lines', x: S.dates, y: nullify(s.q).map(v => v !== null && v <= 0 ? null : v), name: 'Flow', line: { color: C[0], width: 1.3 }, hovertemplate: '%{x}<br>%{y:.4~f} ' + U() + '<extra></extra>' },
      { type: 'scatter', mode: 'lines', x: [S.dates[0], S.dates[s.n - 1]], y: [r.dr.threshold, r.dr.threshold], name: `Threshold Q${o.exceedance}`, line: { color: C[1], width: 2, dash: 'dash' } }
    ], { title: { text: 'Flow and drought threshold' }, shapes, xaxis: { type: 'date', range: [S.dates[Math.max(0, s.n - 5 * 365)], S.dates[s.n - 1]] }, yaxis: { type: 'log', title: { text: flowTitle() } } });
    plot($('#p-ev', root), 'Drought events', [{ type: 'bar', x: ev.map(e => SF.fmtDay(e.start)), y: ev.map(e => e.deficit), marker: { color: C[1] }, width: ev.map(e => Math.max(e.duration, 20) * 86400000), customdata: ev.map(e => [e.duration, SF.fmtDay(e.end)]),
      hovertemplate: 'From %{x} to %{customdata[1]}<br>%{customdata[0]} days<br>Deficit %{y:.4~f} ' + deficitUnit() + '<extra></extra>' }],
      { title: { text: `Drought events: deficit volume (${deficitUnit()})` }, xaxis: { type: 'date' }, yaxis: { title: { text: `Deficit (${deficitUnit()})` } } });
    const top = ev.slice().sort((a, b) => b.deficit - a.deficit).slice(0, 20);
    $('#ev-table', root).innerHTML = ev.length ? table(['Start', 'End', 'Length (days)', `Deficit (${deficitUnit()})`, `Lowest flow (${U()})`],
      top.map(e => [SF.fmtDay(e.start), SF.fmtDay(e.end), e.duration, fmt(e.deficit), fmt(e.minFlow)])) + `<p class="caption">Showing the ${top.length} largest of ${ev.length} events. Total deficit over the record: ${fmt(totalDef)} ${deficitUnit()}. The full list is in the Excel download.</p>` : '<p>No drought events with these settings.</p>';
    wireNext(root);
  }

  /* ================= STEP 9: SIGNATURES ================= */
  function signatureResult() {
    const s = S.series, a = area();
    return cached('sig', () => {
      const inMm = S.settings.unit === 'mmd' || !!a;
      const qmm = S.settings.unit === 'mmd' ? s.q : a ? s.q.map(v => ok(v) ? v * 86.4 / a : NaN) : s.q;
      const sig = SF.signatures(s, qmm, s.p && inMm ? s.p : null, { startMonth: S.settings.startMonth });
      return { sig, inMm, unit: inMm ? 'mm/day' : U() };
    });
  }
  function signatureRows() {
    const { sig, unit } = signatureResult();
    const rows = [
      ['Years of data', sig.years, 'years', 'Length of the record counting only days with data.'],
      ['Mean flow', sig.mean, unit, 'Average daily flow over the record.'],
      ['Median flow (Q50)', sig.median, unit, 'The middle flow: half of all days are higher.'],
      ['Q5 (high flow)', sig.q5, unit, 'Flow exceeded only 5% of the time.'],
      ['Q95 (low flow)', sig.q95, unit, 'Flow exceeded 95% of the time.'],
      ['Coefficient of variation', sig.cv, '–', 'Standard deviation divided by the mean. Higher means more variable flow.'],
      ['FDC slope', sig.fdcSlope, '–', 'Steepness of the flow duration curve between 33% and 66%. Higher means flashier.'],
      ['Baseflow index (Lyne–Hollick)', sig.bfi, '–', 'Share of flow that is baseflow (α = 0.925, as in CAMELS).'],
      ['Flashiness index (Richards–Baker)', sig.flashiness, '–', 'Sum of day-to-day changes divided by total flow. Higher means flow changes quickly.'],
      ['High flow frequency', sig.highFreq, 'days per year', 'Days per year with flow above 9 times the median.'],
      ['High flow duration', sig.highDur, 'days', 'Average length of spells above 9 times the median.'],
      ['Low flow frequency', sig.lowFreq, 'days per year', 'Days per year with flow below 0.2 times the mean.'],
      ['Low flow duration', sig.lowDur, 'days', 'Average length of spells below 0.2 times the mean.'],
      ['Zero flow days', sig.zeroPct, '%', 'Share of days with no flow at all.'],
      ['Half flow date', sig.halfFlowDate, `day of the year from ${MONTH_LONG[S.settings.startMonth - 1]} 1`, 'Day by which half of the year\'s flow has passed. Shows how early or late the wet season delivers water.'],
      ['Recession exponent b', sig.recB, '–', 'From −dQ/dt = a·Qᵇ on dry-season recessions. Near 1 means a linear reservoir.'],
      ['Recession constant K', sig.recK, 'days', 'Time for baseflow to drop to about 37%. Longer means more storage.']
    ];
    if ('runoffRatio' in sig) {
      rows.push(['Runoff ratio', sig.runoffRatio, '–', 'Share of rainfall that leaves as streamflow.']);
      rows.push(['Streamflow elasticity', sig.elasticity, '–', 'If yearly rainfall rises by 1%, yearly flow rises by about this many %. Above 1 means flow is more sensitive than rain (Sankarasubramanian et al., 2001).']);
    }
    return rows;
  }
  function renderSignatures(root) {
    const { inMm } = signatureResult();
    const rows = signatureRows();
    root.innerHTML = `<h1>Signatures</h1>
      <p class="lead">Hydrological signatures are short numbers that describe how a catchment behaves. They are used to compare catchments, to check models and to transfer information to ungauged catchments (regionalisation).</p>
      ${about('About these definitions', `<p>The definitions follow the CAMELS datasets (Addor et al., 2018), so your numbers can be compared directly with published CAMELS and CAMELS-IND values. ${inMm ? 'Flows are in mm/day here, the usual unit for comparing catchments of different size.' : 'Enter the catchment area on the first step to get these values in mm/day, which is needed to compare catchments of different size.'}</p>
        ${S.series.p && !inMm ? '<p>Runoff ratio and elasticity need flow in mm/day, so they appear once you enter the catchment area.</p>' : ''}`, true)}
      ${table(['Signature', 'Value', 'Unit', 'What it means'], rows.map(r => [r[0], fmt(r[1], r[2] === '–' ? 3 : undefined), r[2], r[3]]), { textCols: [3], maxHeight: 900 })}
      ${nextButton('signatures')}`;
    wireNext(root);
  }

  /* ================= STEP 10: TRENDS ================= */
  function trendSeries() {
    const s = S.series, sm = S.settings.startMonth, mv = S.settings.minValid / 100;
    return cached('trendSeries', () => {
      const out = {
        'Annual mean flow': SF.annualMean(s, sm, mv),
        'Annual maximum flow': SF.annualMax(s, sm, mv),
        'Annual 7-day minimum flow': SF.annualMinMoving(s, 7, sm, mv)
      };
      for (const [n, m] of Object.entries(SF.SEASONS)) out[`Mean flow, ${n}`] = SF.seasonalMean(s, m, mv);
      return out;
    });
  }
  function trendTable() {
    return cached('trendTable', () => Object.entries(trendSeries()).map(([name, ser]) => {
      const t = ser.map(a => a.year), x = ser.map(a => a.value);
      return { name, ser, mk: SF.mannKendall(t, x), pt: SF.pettitt(t, x) };
    }));
  }
  function renderTrends(root) {
    const o = S.opts.trends, rows = trendTable();
    const sel = rows.find(r => r.name === o.series) || rows[0];
    const verdict = mk => !mk ? '<span class="tag">too few years</span>' : mk.p < 0.05 ? (mk.slope > 0 ? '<span class="tag up">Rising</span>' : '<span class="tag down">Falling</span>') : '<span class="tag">No clear trend</span>';
    root.innerHTML = `<h1>Trends</h1>
      <p class="lead">Has the flow changed over the years? Two standard tests check for a gradual trend and for a sudden shift.</p>
      ${about('How the trend tests work', `<ul>
        <li>The <b>Mann–Kendall test</b> compares every year with every later year and counts how often the flow went up or down. It needs no assumption about the shape of the data. If the <b>p value</b> is below 0.05, the trend is called statistically significant at 5%.</li>
        <li><b>Sen's slope</b> is the median of the slopes between all pairs of years, a robust estimate of how much the flow changes per year. It is shown here per decade.</li>
        <li>The <b>Pettitt test</b> looks for the single year where the flow shifted suddenly, for example after a dam was built or a diversion started. A p value below 0.05 suggests a real change point.</li>
        <li>Seasons follow IMD: winter (January to February), pre-monsoon (March to May), monsoon (June to September) and post-monsoon (October to December), counted in calendar years.</li>
        <li>A trend test cannot say <i>why</i> flow changed. Check rainfall, land use, abstractions and dams before drawing conclusions. Short records (under about 25 years) can show trends that are just natural ups and downs.</li></ul>`)}
      <h2>All series at a glance</h2>
      ${table(['Series', 'Years', 'Mann–Kendall Z', 'p value', 'Trend at 5%', `Sen's slope (${U()} per decade)`, 'Change (% of mean per decade)', 'Pettitt change year', 'Pettitt p value'],
        rows.map(r => [r.name, r.ser.length, r.mk ? r.mk.Z.toFixed(2) : '–', r.mk ? r.mk.p.toFixed(3) : '–', verdict(r.mk), r.mk ? fmt(10 * r.mk.slope) : '–',
          r.mk ? fmt(1000 * r.mk.slope / SF.mean(r.ser.map(a => a.value)), 1) : '–', r.pt ? r.pt.changeYear : '–', r.pt ? r.pt.p.toFixed(3) : '–']))}
      <div class="controls"><label class="field"><span>Series to plot</span><select id="tser">${rows.map(r => `<option ${r === sel ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label></div>
      <div class="plot" id="p-trend"></div>
      <p class="caption">The dashed line is Sen's slope. When the Pettitt test finds a significant shift, the means before and after the change are drawn in orange.</p>
      ${nextButton('trends')}`;
    $('#tser', root).onchange = e => { o.series = e.target.value; go('trends'); };
    const t = sel.ser.map(a => a.year), x = sel.ser.map(a => a.value), labels = sel.ser.map(a => a.label);
    const data = [{ type: 'scatter', mode: 'lines+markers', x: t, y: x, name: sel.name, line: { color: C[0], width: 2 }, marker: { size: 8, line: { color: '#fff', width: 2 } }, customdata: labels, hovertemplate: '%{customdata}: %{y:.4~f} ' + U() + '<extra></extra>' }];
    const shapes = [];
    if (sel.mk) data.push({ type: 'scatter', mode: 'lines', x: [t[0], t[t.length - 1]], y: [sel.mk.intercept + sel.mk.slope * t[0], sel.mk.intercept + sel.mk.slope * t[t.length - 1]], name: `Sen's slope: ${fmt(10 * sel.mk.slope)} ${U()} per decade (p = ${sel.mk.p.toFixed(3)})`, line: { color: '#191919', dash: 'dash', width: 2 } });
    if (sel.pt && sel.pt.p < 0.05) {
      const k = sel.pt.index;
      data.push({ type: 'scatter', mode: 'lines', x: [t[0], t[k]], y: [sel.pt.meanBefore, sel.pt.meanBefore], name: `Mean before ${sel.pt.changeYear}`, line: { color: C[1], width: 2.5 } });
      data.push({ type: 'scatter', mode: 'lines', x: [t[k + 1], t[t.length - 1]], y: [sel.pt.meanAfter, sel.pt.meanAfter], name: `Mean from ${sel.pt.changeYear} (Pettitt p = ${sel.pt.p.toFixed(3)})`, line: { color: C[1], width: 2.5, dash: 'dot' } });
      shapes.push({ type: 'line', x0: (t[k] + t[k + 1]) / 2, x1: (t[k] + t[k + 1]) / 2, yref: 'paper', y0: 0, y1: 1, line: { color: C[1], width: 1, dash: 'dot' } });
    }
    plot($('#p-trend', root), 'Trend - ' + sel.name, data, { title: { text: sel.name }, shapes, xaxis: { title: { text: S.settings.startMonth !== 1 && !sel.name.startsWith('Mean flow,') ? 'Water year (starting year)' : 'Year' }, dtick: t.length > 30 ? 5 : 2 }, yaxis: { title: { text: flowTitle() } } });
    wireNext(root);
  }

  /* ================= STEP 11: DOWNLOAD ================= */
  function renderDownload(root) {
    root.innerHTML = `<h1>Download results</h1>
      <p class="lead">Take everything with you: one Excel workbook with all the numbers, the daily data with baseflow added, and every chart as a high-resolution picture for your report or thesis.</p>
      <div class="btn-row"><button class="btn" id="xl">Download Excel workbook</button><span class="caption" style="margin:0">Sheets for quality check, annual summary, flow duration, baseflow, recession, floods, low flows, droughts, signatures and trends.</span></div>
      <div class="btn-row"><button class="btn secondary" id="csv">Download daily data (CSV)</button><span class="caption" style="margin:0">Date, flow, rainfall, the three baseflows and the 7-day mean flow.</span></div>
      <div class="btn-row"><button class="btn secondary" id="figs">Download all charts (PNG, zip)</button><span class="caption" style="margin:0">Draws every chart with your current settings at print quality (300 dpi at 16 cm wide).</span></div>
      <div class="progress hidden" id="prog"><div></div></div><p class="caption" id="prog-msg"></p>
      <div class="note">Each chart also has a camera button in its top-right corner that saves just that chart as a PNG.</div>
      <h2>Please cite the methods</h2>
      <ul class="caption" style="font-size:13px;color:#555">
        <li>Addor, N. et al. (2018). Selection of hydrological signatures for large-sample hydrology. Water Resources Research.</li>
        <li>Brutsaert, W. and Nieber, J. L. (1977). Regionalized drought flow hydrographs from a mature glaciated plateau. Water Resources Research.</li>
        <li>Eckhardt, K. (2005). How to construct recursive digital filters for baseflow separation. Hydrological Processes.</li>
        <li>Hosking, J. R. M. and Wallis, J. R. (1997). Regional Frequency Analysis: An Approach Based on L-Moments. Cambridge University Press.</li>
        <li>Ladson, A. R. et al. (2013). A standard approach to baseflow separation using the Lyne and Hollick filter. Australasian Journal of Water Resources.</li>
        <li>Sawicz, K. et al. (2011). Catchment classification: empirical analysis of hydrologic similarity based on catchment function in the eastern USA. Hydrology and Earth System Sciences.</li>
        <li>Van Loon, A. F. (2015). Hydrological drought explained. WIREs Water.</li>
      </ul>`;
    $('#xl', root).onclick = () => { try { downloadExcel(); } catch (e) { console.error(e); toast('Could not make the workbook: ' + e.message, 6000); } };
    $('#csv', root).onclick = downloadCSV;
    $('#figs', root).onclick = () => downloadFigures(root);
  }
  function dailyRows() {
    const s = S.series, bf = baseflowAll(), m7 = SF.movingMean(s.q, 7), r = v => ok(v) ? round(v, 6) : '';
    const head = ['Date', `Flow (${U()})`, ...(s.p ? ['Rainfall (mm)'] : []), `Baseflow Lyne–Hollick (${U()})`, `Baseflow Eckhardt (${U()})`, `Baseflow UKIH (${U()})`, `7-day mean flow (${U()})`];
    const rows = S.dates.map((d, i) => [d, r(s.q[i]), ...(s.p ? [r(s.p[i])] : []), r(bf.lh[i]), r(bf.eckhardt[i]), r(bf.ukih[i]), r(m7[i])]);
    return [head, ...rows];
  }
  function downloadCSV() {
    const csv = dailyRows().map(r => r.map(c => /[",]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c).join(',')).join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv' });
    saveBlob(blob, `${S.name} - daily data with baseflow.csv`);
  }
  function saveBlob(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name.replace(/[\\/:*?"<>|]/g, '-');
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function downloadExcel() {
    const s = S.series, st = S.settings, wb = XLSX.utils.book_new();
    const add = (name, aoa, widths) => { const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = (widths || aoa[0].map(() => 18)).map(w => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, name); };
    const qc = cached('qc', () => SF.qualityCheck(s));
    add('About', [
      ['Streamflow Lab results'], [],
      ['Data file', S.name], ['Made on', new Date().toLocaleString('en-IN')],
      ['Record', `${SF.fmtDay(s.day0)} to ${SF.fmtDay(s.day0 + s.n - 1)}`],
      ['Flow unit', U()], ['Catchment area (km²)', area() || 'not given'],
      ['Year used', yearsLabel()], ['Minimum data for a usable year (%)', st.minValid],
      ['Negative flows', st.negMissing ? 'treated as missing' : 'kept'], ['Missing value codes', st.missingCodes], [],
      ['Settings used'],
      ['Lyne–Hollick α', S.opts.baseflow.lhAlpha], ['Eckhardt α', S.opts.baseflow.eAlpha], ['Eckhardt BFImax', S.opts.baseflow.bfiMax],
      ['Recession months', S.opts.recession.months.map(m => MONTH[m - 1]).join(', ')], ['Recession minimum length (days)', S.opts.recession.minLen], ['Recession days dropped after peak', S.opts.recession.skip],
      ['Low flow duration (days)', S.opts.low.window], ['Drought threshold', `Q${S.opts.low.exceedance}`], ['Drought pooling (days)', S.opts.low.pool], ['Drought minimum length (days)', S.opts.low.minDuration], [],
      ['Made with Streamflow Lab (hpmadival.github.io). Check every result against a plot of the data before using it.']
    ], [38, 60]);
    add('Quality check', [
      ['Item', 'Value'], ['Days in record', qc.total], ['Days with data', qc.valid], ['Missing days', qc.missing], ['Missing (%)', round(qc.missingPct, 3)],
      ['Number of gaps', qc.gaps.length], ['Longest gap (days)', qc.longestGap ? qc.longestGap.days : 0], ['Negative values', qc.negatives], ['Zero flow days', qc.zeros],
      ['Flat runs (10 or more equal days)', qc.flats.length], ['Possible spikes', qc.spikes.length], [],
      ['Gap start', 'Gap end', 'Days missing'], ...qc.gaps.map(g => [SF.fmtDay(g.start), SF.fmtDay(g.end), g.days])
    ], [34, 16, 14]);
    const bf = baseflowAll(), yrs = SF.years(s, st.startMonth, st.minValid / 100), m7 = SF.movingMean(s.q, 7);
    add('Annual summary', [['Year', 'Days with data', 'Usable', `Mean flow (${U()})`, `Maximum flow (${U()})`, 'Date of maximum', `7-day minimum flow (${U()})`, 'BFI Lyne–Hollick', ...(s.p ? ['Rainfall total (mm)'] : [])],
      ...yrs.map(g => {
        const q = s.q.slice(g.i0, g.i1); let mx = -Infinity, at = -1;
        q.forEach((v, i) => { if (ok(v) && v > mx) { mx = v; at = i; } });
        const mn = Math.min(...SF.finite(m7.slice(g.i0, g.i1)));
        return [g.label, g.valid, g.usable ? 'Yes' : 'No', round(SF.mean(q)), ok(mx) ? round(mx) : '', at >= 0 ? S.dates[g.i0 + at] : '', ok(mn) ? round(mn) : '', round(SF.bfi(q, bf.lh.slice(g.i0, g.i1)), 3), ...(s.p ? [round(SF.sum(s.p.slice(g.i0, g.i1)))] : [])];
      })]);
    add('Daily data', dailyRows(), [12, 16, 16, 22, 22, 22, 20]);
    const sorted = cached('sorted', () => SF.sortedAsc(s.q));
    const exs = []; for (let x = 0.5; x < 100; x += x < 1 ? 0.5 : x < 5 ? 1 : x < 95 ? 5 : 1) exs.push(x);
    exs.push(99, 99.5);
    add('Flow duration', [['Exceedance (% of time)', `Flow (${U()})`], ...exs.map(x => [x, round(SF.flowExceeded(sorted, x))]), [], ['FDC slope (33% to 66%)', round(SF.fdcSlope(sorted), 4)]], [26, 16]);
    add('Baseflow', [['Method', 'Settings', 'Baseflow index'],
      ['Lyne–Hollick', `α = ${S.opts.baseflow.lhAlpha}, 3 passes`, round(SF.bfi(s.q, bf.lh), 4)],
      ['Eckhardt', `α = ${S.opts.baseflow.eAlpha}, BFImax = ${S.opts.baseflow.bfiMax}`, round(SF.bfi(s.q, bf.eckhardt), 4)],
      ['UKIH', '5-day blocks, turning point factor 0.9', round(SF.bfi(s.q, bf.ukih), 4)]], [16, 36, 16]);
    const r = recessionResult();
    add('Recession', [['Item', 'Value'], ['Recession periods', r.count], ['Day pairs', r.X.length], ['Exponent b', round(r.b)], ['Coefficient a', round(r.a)], ['R squared', round(r.r2)],
      ['Daily recession factor k', round(r.k)], ['Recession constant from k (days)', round(r.K)], ['Master recession curve K (days)', r.master ? round(r.master.K) : ''], ['Master recession curve Q0', r.master ? round(r.master.Q0) : ''], [],
      [`Mean flow of pair (${U()})`, `Fall in flow per day (${U()})`], ...r.X.map((x, i) => [round(x, 6), round(r.Y[i], 6)])], [34, 24]);
    const { am, fa } = floodResult();
    if (fa) {
      const keys = Object.keys(fa.fits);
      add('Flood frequency', [['Return period (years)', 'Chance in any year (%)', ...keys.flatMap(k => [`${fa.fits[k].name} (${U()})`, `${fa.fits[k].name} lower 95%`, `${fa.fits[k].name} upper 95%`])],
        ...fa.returnPeriods.map((t, j) => [t, round(100 / t), ...keys.flatMap(k => [round(fa.fits[k].quantiles[j]), round(fa.fits[k].lower[j]), round(fa.fits[k].upper[j])])]), [],
        ['Distribution', 'KS distance', 'Passes KS test at 5%', 'Parameters'], ...fa.ranked.map(k => [fa.fits[k].name, round(fa.fits[k].ks), fa.fits[k].ks < fa.ksCritical ? 'Yes' : 'No', Object.entries(fa.fits[k].params).map(([n, v]) => `${n} = ${round(v)}`).join('; ')]), [],
        ['Year', `Annual maximum daily flow (${U()})`, 'Date'], ...am.map(a => [a.label, round(a.value), SF.fmtDay(a.day)])], [22, 22, 22, 22, 22, 22]);
    }
    const lo = lowResult(), w = S.opts.low.window;
    add('Low flows', [['Item', `Value (${U()})`], [`${w}Q2`, round(lo.q2)], [`${w}Q10`, round(lo.q10)], [`${w}Q20`, round(lo.q20)], [],
      ['Year', `${w}-day minimum flow (${U()})`, 'Ending on'], ...lo.mins.map(m => [m.label, round(m.value), SF.fmtDay(m.day)])], [22, 24, 14]);
    add('Droughts', [['Threshold', `Q${S.opts.low.exceedance} = ${round(lo.dr.threshold)} ${U()}`], [],
      ['Start', 'End', 'Length (days)', `Deficit (${deficitUnit()})`, `Lowest flow (${U()})`], ...lo.dr.events.map(e => [SF.fmtDay(e.start), SF.fmtDay(e.end), e.duration, round(e.deficit), round(e.minFlow)])], [14, 14, 14, 18, 18]);
    const { unit } = signatureResult();
    add('Signatures', [['Signature', 'Value', 'Unit', 'What it means'], ...signatureRows().map(rw => [rw[0], round(rw[1]), rw[2], rw[3]]), [], [`Flow-based signatures are in ${unit}.`]], [34, 14, 26, 90]);
    add('Trends', [['Series', 'Years', 'Mann–Kendall Z', 'p value', 'Trend at 5%', `Sen's slope (${U()} per year)`, 'Pettitt change year', 'Pettitt p value', 'Mean before change', 'Mean after change'],
      ...trendTable().map(t => [t.name, t.ser.length, t.mk ? round(t.mk.Z) : '', t.mk ? round(t.mk.p) : '', t.mk ? (t.mk.p < 0.05 ? (t.mk.slope > 0 ? 'Rising' : 'Falling') : 'No clear trend') : '',
        t.mk ? round(t.mk.slope) : '', t.pt ? t.pt.changeYear : '', t.pt ? round(t.pt.p) : '', t.pt ? round(t.pt.meanBefore) : '', t.pt ? round(t.pt.meanAfter) : ''])], [44, 8, 16, 10, 16, 24, 18, 14, 18, 18]);
    XLSX.writeFile(wb, `${S.name} - Streamflow Lab results.xlsx`.replace(/[\\/:*?"<>|]/g, '-'));
  }
  async function downloadFigures(root) {
    const btn = $('#figs', root), prog = $('#prog', root), bar = prog.firstElementChild, msg = $('#prog-msg', root);
    btn.disabled = true; prog.classList.remove('hidden');
    try {
      // draw every step off screen so every chart exists with current settings
      const off = $('#offscreen');
      const ids = ['check', 'look', 'fdc', 'baseflow', 'recession', 'floods', 'low', 'trends'];
      for (let i = 0; i < ids.length; i++) {
        msg.textContent = `Drawing charts: ${STEPS.find(s => s.id === ids[i]).title}…`;
        bar.style.width = `${40 * (i + 1) / ids.length}%`;
        off.innerHTML = ''; RENDER[ids[i]](off);
        await new Promise(r => setTimeout(r, 30));
      }
      // trend charts for every series
      for (const t of trendTable()) { S.opts.trends.series = t.name; off.innerHTML = ''; renderTrends(off); }
      off.innerHTML = '';
      const zip = new JSZip(), names = Object.keys(S.figs);
      for (let i = 0; i < names.length; i++) {
        const f = S.figs[names[i]];
        msg.textContent = `Saving ${names[i]} (${i + 1} of ${names.length})…`;
        bar.style.width = `${40 + 60 * (i + 1) / names.length}%`;
        const L = { ...f.layout, width: 1200, height: Math.max(500, Math.min(1400, f.height * 1200 / Math.max(f.width, 600))) };
        const url = await Plotly.toImage({ data: f.data, layout: L }, { format: 'png', width: L.width, height: L.height, scale: 2 });
        zip.file(`${String(i + 1).padStart(2, '0')} ${names[i].replace(/[\\/:*?"<>|]/g, '-')}.png`, url.split(',')[1], { base64: true });
      }
      saveBlob(await zip.generateAsync({ type: 'blob' }), `${S.name} - Streamflow Lab charts.zip`);
      msg.textContent = `Saved ${names.length} charts.`;
    } catch (e) { console.error(e); msg.textContent = 'Could not save the charts: ' + e.message; }
    btn.disabled = false; setTimeout(() => prog.classList.add('hidden'), 1500);
  }

  const RENDER = { load: renderLoad, check: renderCheck, look: renderLook, fdc: renderFDC, baseflow: renderBaseflow, recession: renderRecession, floods: renderFloods, low: renderLow, signatures: renderSignatures, trends: renderTrends, download: renderDownload };


  window.addEventListener('DOMContentLoaded', () => { receiveFromGapFill(); go('load'); });
  if (document.readyState !== 'loading') { receiveFromGapFill(); go('load'); }
})();

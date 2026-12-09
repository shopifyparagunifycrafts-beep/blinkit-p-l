import './styles.css';
import { supabase, configured, publicMode } from './lib/supabase.js';
import * as db from './lib/db.js';
import { core, S, monthKeys, current, slBanner, knownSkus } from './lib/model.js';
import { monLabel } from './lib/mapping.js';
import { $, esc, inr, lakh, monShort } from './lib/format.js';
import { readAdSpendSheet, readAdsReport, seedSkus } from './lib/ads.js';
import { downloadWorkbook } from './lib/export.js';
import { viewSummary, viewSku, bindSku, viewActions, bindActions, viewCosts, bindCosts, viewSl, bindSl } from './views.js';
import { ui } from './ui.js';

const app = document.getElementById('app');

/* ---------- theme ---------- */
function applyTheme() {
  const t = localStorage.getItem('theme');
  if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme');
}
function toggleTheme() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches);
  localStorage.setItem('theme', dark ? 'light' : 'dark');
  applyTheme();
}
applyTheme();

/* ---------- screens ---------- */
function screenMessage(title, body, extra = '') {
  app.innerHTML = `<div class="wrap"><div class="panel login"><span class="eyebrow">Goyal Metal Crafts · Parage &amp; Unify on Blinkit</span><h1>${title}</h1><p class="muted" style="margin:0">${body}</p>${extra}</div></div>`;
}

function screenLogin(note = '') {
  screenMessage('Blinkit Monthly P&amp;L', 'Sign in with the email you were invited with. We will email you a one-time link.', `
    <form id="loginForm">
      <label class="small" for="email">Email</label>
      <input type="email" id="email" required autocomplete="email" placeholder="you@company.com">
      <button class="btn primary" type="submit" id="loginBtn">Email me a sign-in link</button>
      <div class="small" id="loginMsg" role="status">${note}</div>
    </form>`);
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#loginBtn'), msg = $('#loginMsg');
    btn.disabled = true; msg.textContent = 'Sending…';
    const { error } = await supabase.auth.signInWithOtp({ email: $('#email').value.trim(), options: { shouldCreateUser: false, emailRedirectTo: location.origin } });
    btn.disabled = false;
    if (error) msg.innerHTML = `<span style="color:var(--bad)">Could not send the link: ${esc(error.message)}. If this email has not been invited yet, ask the owner to invite it.</span>`;
    else msg.textContent = 'Check your inbox for the sign-in link (it can take a minute). You can close this tab.';
  };
}

/* ---------- boot ---------- */
async function boot() {
  if (!configured) {
    screenMessage('Setup needed', 'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are not set. Copy .env.example to .env (locally) or add them in the Vercel project settings, then rebuild.');
    return;
  }
  if (publicMode) { S.user = null; S.allowed = true; mountShell(); await refreshAll(); return; }
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') { S.user = null; screenLogin(); }
    else if (session && (!S.user || S.user.id !== session.user.id)) { S.user = session.user; start(); }
  });
  const { data } = await supabase.auth.getSession();
  if (!data.session) screenLogin();
}

async function start() {
  screenMessage('Checking access…', 'One moment.');
  try {
    S.allowed = await db.checkAllowed();
  } catch (err) {
    screenMessage('Could not check access', esc(err.message), '<button class="btn" id="so">Sign out</button>');
    $('#so').onclick = () => supabase.auth.signOut();
    return;
  }
  if (!S.allowed) {
    screenMessage('You are signed in, but not on the access list', `${esc(S.user.email || '')} has not been added to this app yet. Ask the owner to add you, then sign in again.`, '<button class="btn" id="so">Sign out</button>');
    $('#so').onclick = () => supabase.auth.signOut();
    return;
  }
  mountShell();
  await refreshAll();
}

async function refreshAll() {
  S.monthsLoaded = false; S.loadNote = '';
  render();
  const timer = setTimeout(() => { if (!S.monthsLoaded) { S.loadNote = 'Saved months are taking a while to load…'; render(); } }, 10000);
  try {
    S.months = await db.loadMonths();
    deriveSlMap();
    S.monthsLoaded = true;
    if (!S.sel || (S.sel !== 'preview' && !S.months[S.sel])) { const ks = monthKeys(); S.sel = ks.length ? ks[ks.length - 1] : (S.preview ? 'preview' : null); }
  } catch (err) { S.monthsLoaded = true; S.loadNote = 'Saved months could not be loaded. ' + err.message; }
  clearTimeout(timer);
  try { S.costs = await db.loadCosts(); } catch (err) { showBanner('err', 'Cost master could not be loaded. ' + err.message); }
  S.costsLoaded = true;
  render();
}

function deriveSlMap() {
  S.slmap = {};
  for (const k of monthKeys()) {
    const m = S.months[k];
    (m.sl && m.sl.banner || []).forEach((c) => { if ((c.skus || []).length) S.slmap[c.id] = { name: c.name, skus: c.skus }; });
  }
}

/* ---------- shell ---------- */
function mountShell() {
  app.innerHTML = `
<div class="wrap">
  <header class="top">
    <div class="brand">
      <span class="eyebrow">Goyal Metal Crafts · Parage &amp; Unify on Blinkit</span>
      <h1>Blinkit Monthly P&amp;L</h1>
    </div>
    <div class="top-right">
      <div class="row-flex small muted">${publicMode ? '' : `<span>${esc(S.user.email || '')}</span>`}<button class="btn link" id="themeBtn" type="button">Light / dark</button>${publicMode ? '' : '<button class="btn link" id="signOut" type="button">Sign out</button>'}</div>
      <div class="months" id="months" aria-label="Months"></div>
    </div>
  </header>
  <section class="intake">
    <div class="panel" style="display:grid;gap:12px">
      <div class="row-flex" style="justify-content:space-between"><h2>Add a month</h2><span class="small muted">Payout zip from Blinkit Seller Hub</span></div>
      <label class="drop" id="drop" for="file">
        <strong>Drop the payout zip here, or choose it</strong>
        <span class="small muted">Example: payout_sheet_2026-11-01_To_2026-11-30.zip. You can also pick the files inside it: A&amp;B. Order_level_charges.xlsx, C. Inventory_charges.xlsx and Payout Breakup.xlsx.</span>
        <input type="file" id="file" accept=".zip,.xlsx" multiple>
      </label>
      <ol class="steps" id="steps" hidden></ol>
    </div>
    <div class="panel" style="display:grid;gap:10px;align-content:start">
      <h2>Ad spend for the month</h2>
      <p class="small muted" style="margin:0">Enter the month's total ad spend, and optionally upload a sheet with Product ID and Spend columns so it can be split by product (scaled to the total you enter).</p>
      <div class="row-flex"><label for="adTotal" class="small">Total ad spend (₹)</label><input type="number" id="adTotal" min="0" step="1" placeholder="e.g. 2367448" style="width:150px"></div>
      <label class="small" for="adFile">Ad spend by product (.csv or .xlsx, optional)</label>
      <input type="file" id="adFile" accept=".csv,.xlsx">
      <div class="small muted" id="adStatus" role="status"></div>
      <div style="border-top:1px solid var(--line);padding-top:10px;display:grid;gap:8px">
        <h3>SL banner and display ads</h3>
        <p class="small muted" style="margin:0">Upload Blinkit's ads report (Report_…xls). Each SL banner campaign's spend is split across the SKUs in that campaign by their sales. Display ads spend is split across all SKUs by their share of total sales.</p>
        <label class="small" for="slFile">Blinkit ads report (.xls or .xlsx)</label>
        <input type="file" id="slFile" accept=".xls,.xlsx">
        <div class="row-flex"><label for="dispIn" class="small">Display ads spend (₹)</label><input type="number" id="dispIn" min="0" step="1" placeholder="0" style="width:150px"></div>
        <div class="small muted" id="slStatus" role="status"></div>
      </div>
    </div>
  </section>
  <div id="banner"></div>
  <nav class="tabs" role="tablist" aria-label="Views">
    <button class="tab" role="tab" aria-selected="true" data-tab="summary">Summary</button>
    <button class="tab" role="tab" aria-selected="false" data-tab="sku">SKU P&amp;L</button>
    <button class="tab" role="tab" aria-selected="false" data-tab="sl">SL &amp; display</button>
    <button class="tab" role="tab" aria-selected="false" data-tab="actions">Recommended actions</button>
    <button class="tab" role="tab" aria-selected="false" data-tab="costs">Cost master</button>
  </nav>
  <main id="view" aria-live="polite"></main>
</div>`;
  $('#themeBtn').onclick = toggleTheme;
  if ($('#signOut')) $('#signOut').onclick = () => supabase.auth.signOut();
  document.querySelectorAll('.tab').forEach((t) => { t.onclick = () => { S.tab = t.dataset.tab; render(); }; });
  $('#file').addEventListener('change', (e) => processFiles(e.target.files));
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => processFiles(e.dataTransfer.files));
  $('#adTotal').addEventListener('change', onAdTotal);
  $('#adFile').addEventListener('change', onAdFile);
  $('#slFile').addEventListener('change', onSlFile);
  $('#dispIn').addEventListener('change', onDisplay);
}

/* ---------- payout upload (parsed in a Web Worker) ---------- */
let stepsState = [];
function setStep(id, state, text) {
  const s = stepsState.find((x) => x.id === id);
  if (s) { s.state = state; s.text = text; } else stepsState.push({ id, state, text });
  drawSteps();
}
function drawSteps() {
  const el = $('#steps');
  el.hidden = !stepsState.length;
  el.innerHTML = stepsState.map((s) => `<li class="${s.state}"><span class="dot"></span><span>${esc(s.text)}</span></li>`).join('');
}

function processFiles(files) {
  if (!files || !files.length) return;
  stepsState = []; drawSteps();
  setStep('start', 'run', 'Starting');
  let w;
  try { w = new Worker(new URL('./lib/parse.worker.js', import.meta.url), { type: 'module' }); }
  catch (e) { setStep('start', 'err', 'This browser could not start the file reader: ' + e.message); return; }
  setStep('start', 'ok', 'Reading ' + Array.from(files).map((f) => f.name).join(', '));
  w.onmessage = async (e) => {
    const m = e.data;
    if (m.type === 'step') setStep(m.id, m.state, m.text);
    else if (m.type === 'error') { setStep('fail', 'err', m.message); w.terminate(); }
    else if (m.type === 'done') { w.terminate(); try { await onAggregated(m.agg, m.srcName); } catch (err) { setStep('fail', 'err', 'Could not build the P&L: ' + err.message); } }
  };
  w.onerror = (e) => { setStep('fail', 'err', 'The file reader stopped: ' + (e.message || 'unknown error') + '. Try a desktop browser with more free memory.'); };
  w.postMessage({ files: Array.from(files) });
}

async function onAggregated(agg, srcName) {
  if (!agg.month) { setStep('month', 'err', 'Could not tell which month this payout covers.'); return; }
  const { rows, storageOnly } = core.buildRows(agg, S.costs, null);
  const pv = { month: agg.month, label: monLabel(agg.month), source: srcName, rows, storageOnly, breakup: agg.breakup, warnings: agg.warnings || [], netPayout: agg.netPayout, customerPayableGross: agg.customerPayableGross, returnsGross: agg.returnsGross, lastStockDate: agg.lastStockDate, adsTotal: null, assocTotal: null, adsSource: '', basis: agg.basis || '', gstAdj: agg.gstAdj || 0, outTax: agg.outTax || 0, feeGst: agg.feeGst || 0 };
  // Re-uploading a saved month keeps its ad spend, SL banner and display split
  const old = S.months[agg.month];
  if (old && old.adsTotal) {
    const byI = {};
    (old.rows || []).forEach((r) => { byI[r.i] = r; });
    pv.rows.forEach((r) => { const o = byI[r.i]; if (o && o.as != null) r.as = o.as; });
    pv.adsTotal = old.adsTotal; pv.assocTotal = old.assocTotal; pv.adsSource = old.adsSource || '';
    if (old.sl) pv.sl = JSON.parse(JSON.stringify(old.sl));
  }
  (agg.warnings || []).forEach((w, i) => setStep('w' + i, 'warn', w));
  const missing = rows.filter((r) => r.cs == null).length;
  if (missing) setStep('cost', 'warn', missing + ' SKUs have no landed cost on file. Add them in the Cost master.');
  S.preview = pv; S.sel = 'preview'; S.banner = null; render();
  if (pv.adsTotal) setStep('ads', 'ok', 'Kept the ad spend already saved for ' + pv.label + ' (' + lakh(pv.adsTotal) + ')');
  else setStep('ads', 'warn', 'Add this month\'s ad spend: enter the total, and/or upload ad spend by product and the Blinkit ads report.');
}

/* ---------- ad inputs ---------- */
function applyAds(m, byPid, assocTotal, total, src) {
  m.rows.forEach((r) => { r.as = r.p && byPid ? (byPid[r.p] || 0) : 0; delete r.ad; });
  m.assocTotal = assocTotal; m.adsTotal = total; m.adsSource = src; m.adsDirty = true;
  render();
}
function onAdTotal(e) {
  const m = current(), v = +e.target.value;
  if (!m || !(v > 0)) return;
  if (m.assocTotal > 0) { m.adsTotal = v; m.adsSource = 'Per-product spend scaled to the total you entered'; }
  else { m.adsTotal = v; m.assocTotal = 0; m.adsSource = 'Total entered by hand (no per-product split)'; }
  m.adsDirty = true;
  $('#adStatus').textContent = 'Using ' + inr(v) + ' as total ad spend for ' + m.label + '.';
  render();
}
async function onAdFile(e) {
  const f = e.target.files[0], m = current(), st = $('#adStatus');
  if (!f) return;
  if (!m) { st.textContent = 'Add or pick a month first.'; return; }
  try {
    const { byPid, sum, count } = await readAdSpendSheet(f, m.rows);
    const total = +$('#adTotal').value > 0 ? +$('#adTotal').value : sum;
    applyAds(m, byPid, sum, total, 'Uploaded ad sheet (' + f.name + ')' + (total !== sum ? ' scaled to the total you entered' : ''));
    st.textContent = 'Read ' + count + ' products, ' + inr(sum) + ' spend.';
  } catch (err) { st.textContent = 'Could not read that file: ' + err.message + '.'; }
}
async function onSlFile(e) {
  const f = e.target.files[0], m = current(), st = $('#slStatus');
  if (!f) return;
  if (!m) { st.textContent = 'Add or pick a month first.'; return; }
  st.textContent = 'Reading ' + f.name + '…';
  try {
    const rep = await readAdsReport(f, m.month);
    const display = (m.sl && +m.sl.display) || 0;
    m.sl = { source: f.name, from: rep.from, to: rep.to, pl: rep.pl, rec: rep.rec, display, banner: rep.banner.map((c) => { const s = seedSkus(c, m); return { ...c, skus: s.skus, how: s.how }; }) };
    const bt = slBanner(m);
    m.adsTotal = rep.pl + rep.rec + bt;
    m.adsSource = 'Blinkit ads report ' + f.name + ' (' + rep.from + ' to ' + rep.to + ')';
    m.adsDirty = true;
    const need = m.sl.banner.filter((c) => c.how === 'guess' || c.how === 'none').length;
    st.textContent = 'Read ' + rep.from + ' to ' + rep.to + ': product listing ' + lakh(rep.pl) + ', recommendation ' + lakh(rep.rec) + ', SL banner ' + lakh(bt) + ' across ' + m.sl.banner.length + ' campaigns.' + (rep.outside ? ' ' + rep.outside + ' rows outside ' + m.label + ' were left out.' : '') + (need ? ' Check the SKUs for ' + need + ' campaign' + (need > 1 ? 's' : '') + ' in the SL & display tab.' : '');
    S.tab = 'sl'; render();
  } catch (err) { st.textContent = 'Could not read that file: ' + err.message + '.'; }
}
function onDisplay(e) {
  const m = current();
  if (!m) return;
  const v = Math.max(0, +e.target.value || 0);
  m.sl = m.sl || { banner: [], display: 0 };
  m.sl.display = v; m.adsDirty = true;
  $('#slStatus').textContent = v ? 'Display ads ' + inr(v) + ' split across all SKUs by sales share.' : 'No display ads spend for ' + m.label + '.';
  render();
}

/* ---------- save / delete ---------- */
async function onSaveMonth() {
  const m = current();
  if (!m || S.saving) return;
  S.saving = true; render();
  try {
    await db.saveMonth(m);
    const fresh = await db.loadMonths();
    S.months = fresh; deriveSlMap();
    if (S.sel === 'preview') { S.preview = null; S.sel = m.month; }
    showBanner('note', m.label + ' is saved. It now appears in the month list for everyone with access.');
  } catch (err) {
    showBanner('err', err.message + '. Nothing was lost: your unsaved P&L is still on screen, so try Save again.');
  }
  S.saving = false; render();
}
async function onDeleteMonth() {
  const m = current();
  if (!m || S.sel === 'preview' || !S.months[m.month]) return;
  const ok = confirm('Delete ' + m.label + ' from the saved months?\n\nThis removes its SKU rows, storage-only rows and SL campaigns. You can add it again by uploading its payout zip, but any ad spend entered by hand would be lost.');
  if (!ok) return;
  try {
    await db.deleteMonth(m.month);
    delete S.months[m.month]; deriveSlMap();
    const ks = monthKeys(); S.sel = ks.length ? ks[ks.length - 1] : (S.preview ? 'preview' : null);
    showBanner('note', m.label + ' was deleted.');
  } catch (err) { showBanner('err', err.message); }
  render();
}
async function onSaveCosts() {
  const edits = S.costEdits, ids = Object.keys(edits);
  if (!ids.length) return;
  const items = {};
  const m = current();
  ids.forEach((id) => {
    const base = S.costs[id] || {}, r = m ? m.rows.find((x) => x.i === id) || {} : {};
    items[id] = { sku: base.sku || r.s || '', pid: base.pid || r.p || '', name: base.name || r.n || '', cs: edits[id] };
  });
  try {
    await db.saveCosts(items);
    Object.assign(S.costs, items);
    if (S.preview) S.preview.rows.forEach((r) => { if (items[r.i]) { r.cs = items[r.i].cs; if (!r.s) r.s = items[r.i].sku; } });
    S.costEdits = {};
    showBanner('note', 'Saved ' + ids.length + ' cost' + (ids.length > 1 ? 's' : '') + '. Re-save a month to apply new costs to it.');
  } catch (err) { showBanner('err', err.message); }
  render();
}

function showBanner(kind, text) { S.banner = { kind, text }; render(); }

/* ---------- render ---------- */
function drawMonths() {
  const el = $('#months'), ks = monthKeys();
  let h = '';
  if (S.preview) h += `<button class="chip preview" data-m="preview" aria-pressed="${S.sel === 'preview'}">${esc(monShort(S.preview.month))} · unsaved</button>`;
  h += ks.slice().reverse().map((k) => `<button class="chip" data-m="${k}" aria-pressed="${S.sel === k}">${esc(monShort(k))}</button>`).join('');
  if (!h) h = `<span class="muted small">${S.monthsLoaded ? 'No saved months yet' : 'Loading saved months…'}</span>`;
  el.innerHTML = h;
  el.querySelectorAll('button').forEach((b) => { b.onclick = () => { S.sel = b.dataset.m; S.banner = null; render(); }; });
}

function drawBanner() {
  const el = $('#banner'), m = current();
  let h = '';
  if (S.banner) h += `<div class="banner ${S.banner.kind}" role="${S.banner.kind === 'err' ? 'alert' : 'status'}"><span>${esc(S.banner.text)}</span><button class="btn" id="bClose">Dismiss</button></div>`;
  if (m) {
    const isPrev = S.sel === 'preview', exists = !!S.months[m.month];
    const canSave = isPrev || m.adsDirty;
    const dsp = (m.sl && +m.sl.display) || 0;
    const adsLine = m.adsTotal ? `Ad spend ${lakh(m.adsTotal + dsp)}${slBanner(m) ? ' incl. SL banner ' + lakh(slBanner(m)) : ''}${dsp ? ' + display ' + lakh(dsp) : ''} · ${esc(m.adsSource)}` : (dsp ? 'Display ads ' + lakh(dsp) + '; ad spend not added yet' : 'Ad spend not added yet');
    h += `<div class="banner ${isPrev ? 'preview' : 'note'}"><span><strong>${esc(m.label)}</strong>${isPrev ? ' — read from ' + esc(m.source || 'your upload') + ', not saved yet' : ''}<br><span class="small muted">${adsLine}</span>${m.basis === 'exgst' ? '' : '<br><span class="small" style="color:var(--warn)">Saved including GST. Upload this month’s payout zip again to switch it to ex GST.</span>'}</span>
      <span class="row-flex"><button class="btn" id="dlBtn">Download Excel</button>${exists && !isPrev ? '<button class="btn danger" id="delBtn">Delete month</button>' : ''}${canSave ? `<button class="btn primary" id="saveBtn" ${S.saving ? 'disabled' : ''}>${S.saving ? 'Saving…' : (exists ? 'Replace saved ' + esc(m.label) : 'Save ' + esc(m.label))}</button>` : ''}</span></div>`;
  }
  el.innerHTML = h;
  const c = $('#bClose'); if (c) c.onclick = () => { S.banner = null; render(); };
  const s = $('#saveBtn'); if (s) s.onclick = onSaveMonth;
  const d = $('#dlBtn'); if (d) d.onclick = () => { try { downloadWorkbook(m); } catch (err) { showBanner('err', 'The download did not start: ' + err.message); } };
  const x = $('#delBtn'); if (x) x.onclick = onDeleteMonth;
}

function render() {
  if (!$('#view')) return;
  drawMonths(); drawBanner();
  { const di = $('#dispIn'), cm = current(); if (di && document.activeElement !== di) di.value = cm && cm.sl && +cm.sl.display ? cm.sl.display : ''; }
  document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === S.tab)));
  const v = $('#view'), m = current();
  if (S.tab === 'costs') { v.innerHTML = viewCosts(); bindCosts(onSaveCosts); return; }
  if (!m) {
    v.innerHTML = `<div class="panel empty">${!S.monthsLoaded ? 'Loading your saved P&amp;L months…' : (S.loadNote ? esc(S.loadNote) : 'No months saved yet. Add a payout zip above to build the first P&amp;L.')}</div>`;
    return;
  }
  if (S.tab === 'summary') v.innerHTML = viewSummary(m);
  else if (S.tab === 'sku') { v.innerHTML = viewSku(m); bindSku(); }
  else if (S.tab === 'actions') { v.innerHTML = viewActions(m); bindActions(); }
  else if (S.tab === 'sl') { v.innerHTML = viewSl(m); bindSl(knownSkus); }
}
ui.render = render;

boot();

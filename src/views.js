/* Tab views, ported from the artifact. Each viewX returns an HTML string; bindX attaches handlers. */
import { core, S, current, prevOf, factorOf, ALLOC, AR, TT, rowsOf, invCharges } from './lib/model.js';
import { $, esc, inr, lakh, int, pc, monShort, deltaChip } from './lib/format.js';
import { ui } from './ui.js';

export function kpi(label, val, sub, delta) { return `<div class="kpi"><span class="eyebrow">${label}</span><span class="v">${val}</span><span class="s">${sub || ''} ${delta || ''}</span></div>`; }

function bridge(m, prev) {
  const f = factorOf(m), pf = factorOf(prev);
  const P = {};
  AR(prev).forEach((r) => { P[r.i] = r; });
  let vol = 0, fee = 0, stor = 0, cost = 0, newS = 0, lost = 0;
  const seen = {};
  AR(m).forEach((r) => {
    const c = core.calcRow(r, f), p = P[r.i];
    seen[r.i] = 1;
    if (!p) { newS += c.total; return; }
    const q = core.calcRow(p, pf);
    if (q.net <= 0) { newS += c.total; return; }
    vol += (c.net - q.net) * q.margin; fee += (c.netu - q.netu) * c.net; stor += -(c.storu - q.storu) * c.net; cost += -(c.cs - q.cs) * c.net;
  });
  AR(prev).forEach((p) => { if (!seen[p.i]) { const q = core.calcRow(p, pf); lost -= q.total; } });
  const items = [['More or fewer units sold', vol], ['Payout per unit (price, fees)', fee], ['Storage per unit', stor], ['Landed cost per unit', cost], ['New SKUs this month', newS], ['SKUs not sold this month', lost]].filter((x) => Math.abs(x[1]) >= 1);
  const max = Math.max(1, ...items.map((x) => Math.abs(x[1])));
  return `<div class="bridge">${items.map(([l, v]) => { const w = Math.abs(v) / max * 50; const left = v >= 0 ? 50 : 50 - w; return `<div class="bar"><span>${l}</span><span class="track"><span class="mid"></span><i style="left:${left}%;width:${w}%;background:${v >= 0 ? 'var(--good)' : 'var(--bad)'}"></i></span><span class="num" style="text-align:right;color:${v >= 0 ? 'var(--good)' : 'var(--bad)'}">${v >= 0 ? '+' : ''}${lakh(v)}</span></div>`; }).join('')}</div>`;
}

export function viewSummary(m) {
  const prev = prevOf(m), f = factorOf(m);
  const t = TT(m), pt = (prev && (prev.basis || '') === (m.basis || '')) ? TT(prev) : null;
  const g = (k) => (pt ? pt[k] : null);
  let h = `<div style="display:grid;gap:16px">`;
  h += `<div class="row-flex" style="justify-content:space-between"><h2>${esc(m.label)} at a glance</h2><span class="small muted">${pt ? 'Compared with ' + esc(prev.label) : (prev ? 'Not compared with ' + esc(prev.label) + ': it is saved including GST' : 'No earlier month saved to compare')}</span></div>`;
  h += `<div class="kpis">
    ${kpi('Net units sold', int(t.net), 'returns ' + pc(t.retp), deltaChip(t.net, g('net')))}
    ${kpi(m.basis === 'exgst' ? 'Sales (ex GST)' : 'Sales (incl GST)', lakh(t.gross), 'payout ' + lakh(t.inf), deltaChip(t.gross, g('gross')))}
    ${kpi('Margin before ads', lakh(t.before), pc(t.beforePct) + ' of sales', deltaChip(t.beforePct, g('beforePct'), { pts: true }))}
    ${kpi('Ad spend', t.ad ? lakh(t.ad) : '—', 'TACOS ' + (t.ad ? pc(t.tacos) : '—'), t.ad ? deltaChip(t.tacos, g('tacos'), { pts: true, invert: true }) : '')}
    ${kpi('Margin after ads', t.ad ? lakh(t.after) : '—', t.ad ? pc(t.afterPct) + ' of sales' : 'add ad spend', t.ad ? deltaChip(t.afterPct, g('afterPct'), { pts: true }) : '')}
    ${kpi('Storage', lakh(t.storage), inr(t.storu, 1) + ' per unit', deltaChip(t.storu, g('storu'), { invert: true }))}
  </div>`;
  h += `<div class="grid2">`;
  if (pt) h += `<div class="panel" style="display:grid;gap:10px"><h3>What moved margin before ads</h3><p class="small muted" style="margin:0">Change from ${esc(prev.label)} to ${esc(m.label)}: ${(t.before - pt.before) >= 0 ? '+' : ''}${lakh(t.before - pt.before)}. Same SKUs compared unit for unit.</p>${bridge(m, prev)}</div>`;
  if (m.netPayout != null) {
    const inv = invCharges(m), gadj = m.basis === 'exgst' ? (m.gstAdj || 0) : 0, before = m.netPayout - inv - gadj, diff = t.NET - before;
    h += `<div class="panel" style="display:grid;gap:8px"><h3>Ties to Blinkit's payout</h3><div class="scroll"><table><tbody>
      ${(m.breakup || []).map((b) => `<tr><td>${esc((b.code ? b.code + ' ' : '') + b.label)}</td><td class="n">${inr(b.amount)}</td></tr>`).join('')}
      <tr class="total"><td>Net payout in this cycle</td><td class="n">${inr(m.netPayout)}</td></tr>
      <tr><td>Payout before storage and recall charges</td><td class="n">${inr(m.netPayout - inv)}</td></tr>
      ${gadj ? `<tr><td>Less GST: output GST on sales, net of GST on Blinkit's fees</td><td class="n">${inr(-gadj)}</td></tr><tr><td>Payout before storage, ex GST</td><td class="n">${inr(before)}</td></tr>` : ''}
      <tr><td>P&amp;L NET total (inflow + refunds)</td><td class="n">${inr(t.NET)}</td></tr>
      <tr><td><strong>Difference</strong></td><td class="n" style="color:${Math.abs(diff) < 1000 ? 'var(--good)' : 'var(--bad)'}">${inr(diff)}</td></tr>
    </tbody></table></div></div>`;
  } else h += `<div class="panel"><h3>Ties to Blinkit's payout</h3><p class="small muted">No payout breakup stored for ${esc(m.label)}${m.source ? ' (source: ' + esc(m.source) + ')' : ''}.</p></div>`;
  h += `</div>`;
  const calc = AR(m).map((r) => ({ r, c: core.calcRow(r, f) })).filter((x) => x.c.net > 0);
  const key = t.adKnown ? (x) => x.c.totalAfter : (x) => x.c.total;
  const top = calc.slice().sort((a, b) => key(b) - key(a)).slice(0, 8), bot = calc.slice().sort((a, b) => key(a) - key(b)).filter((x) => key(x) < 0).slice(0, 8);
  const tbl = (list, title) => `<div class="panel" style="display:grid;gap:8px"><h3>${title}</h3><div class="scroll"><table><thead><tr><th>SKU</th><th class="n">Units</th><th class="n">${t.adKnown ? 'After ads' : 'Before ads'}</th><th class="n">% of sales</th><th>Stock</th></tr></thead><tbody>${list.map((x) => `<tr><td><strong>${esc(x.r.s || x.r.i)}</strong><br><span class="small muted">${esc(x.r.n)}</span></td><td class="n">${int(x.c.net)}</td><td class="n">${lakh(key(x))}</td><td class="n">${pc(t.adKnown ? x.c.afterPct : x.c.pct, 0)}</td><td class="small">${esc(x.c.label)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">None</td></tr>'}</tbody></table></div></div>`;
  h += `<div class="grid2">${tbl(top, 'Biggest earners')}${tbl(bot, t.adKnown ? 'Losing money after ads' : 'Losing money before ads')}</div>`;
  if (t.adKnown && t.loss) h += `<p class="small muted" style="margin:0">${t.loss} SKUs lost money after ads this month, ${lakh(t.lossAmt)} in total.</p>`;
  if ((m.storageOnly || []).length) { const tot = m.storageOnly.reduce((a, x) => a + x.ag, 0); h += `<details class="panel"><summary>${m.storageOnly.length} items had storage charges but no sales (${lakh(tot)})</summary><div class="scroll" style="margin-top:8px"><table><thead><tr><th>Item</th><th class="n">Ageing storage</th><th class="n">Stock at month end</th></tr></thead><tbody>${m.storageOnly.map((x) => `<tr><td>${esc(x.s || x.i)} <span class="small muted">${esc(x.n)}</span></td><td class="n">${inr(x.ag)}</td><td class="n">${int(x.st)}</td></tr>`).join('')}</tbody></table></div></details>`; }
  h += `<details class="panel"><summary>How this P&amp;L is calculated</summary><ul class="notes" style="margin-top:8px">
    <li>Everything is net of GST: sales, payout, fees, storage, ad spend and landed cost. INFLOW is Blinkit's item-level payout on forward orders with the output GST on the sale taken out and the GST on Blinkit's commission and shipping put back (it is input credit). REFUND COST is the same on returns, plus customer return charges before GST. Cancelled orders appear as a sale and a return, as Blinkit reports them. Months saved before this change show a warning until their payout zip is uploaded again.</li>
    <li>NET = INFLOW + REFUND COST. MARGIN = NET per unit − landed cost − storage per unit, all per net unit sold. Landed cost (CS, incl. outward shipping) is charged on every unit shipped, including units later returned, as in your manual P&amp;L. Upfront storage is ₹5 on every unit shipped, returns included, whatever Blinkit bills for inwarding that month; ageing storage is the Aging Amount less reversals and credit notes, before GST.</li>
    <li>ASP is sales value after returns ÷ net units. Stock cover = sellable units on the last ageing date ÷ the month's net units.</li>
    <li>Ad spend: Blinkit counts a multi-product campaign's full spend against each product in it, so product listing and recommendation spend is scaled to its real total. When a Blinkit ads report is added, each SL banner campaign's spend goes to the SKUs in that campaign by their sales, and display ads spend goes to every SKU by its share of total sales (SL &amp; display tab). TACOS = ad spend ÷ INFLOW.</li>
    <li>Recall charges and the gap between Blinkit's billed upfront charge and ₹5 per unit stay in the payout reconciliation, not in SKU rows.</li></ul></details>`;
  h += `</div>`;
  return h;
}

const SKU_COLS = [['s', 'SKU', 0], ['net', 'Net units', 1], ['retp', 'Return %', 1], ['asp', 'ASP', 1], ['netu', 'Payout/unit', 1], ['cs', 'CS', 1], ['storu', 'Storage/unit', 1], ['margin', 'Margin/unit', 1], ['pct', 'Margin %', 1], ['total', 'Total before ads', 1], ['ad', 'Ad spend', 1], ['tacos', 'TACOS', 1], ['afterPct', 'After ads %', 1], ['totalAfter', 'Total after ads', 1], ['cover', 'Stock cover', 1]];

export function viewSku(m) {
  const f = factorOf(m), q = S.skuQ.toLowerCase();
  let list = AR(m).map((r) => ({ r, c: core.calcRow(r, f) }));
  if (q) list = list.filter((x) => (x.r.s + ' ' + x.r.n + ' ' + x.r.i).toLowerCase().includes(q));
  if (S.skuFilter === 'loss') list = list.filter((x) => (x.c.totalAfter ?? x.c.total) < 0);
  if (S.skuFilter === 'nocost') list = list.filter((x) => x.c.missingCost);
  if (S.skuFilter === 'over') list = list.filter((x) => x.c.cover != null && x.c.cover >= 2.5);
  const { k, d } = S.skuSort;
  const val = (x) => (k === 's' ? (x.r.s || x.r.i) : k === 'asp' ? x.r.asp : (k in x.c ? x.c[k] : x.r[k]));
  list.sort((a, b) => { const A = val(a), B = val(b); if (typeof A === 'string') return d * A.localeCompare(B); return d * ((A ?? -Infinity) - (B ?? -Infinity)); });
  const t = TT(m);
  const fm = { net: int, retp: (x) => pc(x, 1), asp: (x) => inr(x), netu: (x) => inr(x, 1), cs: (x) => inr(x, 1), storu: (x) => inr(x, 1), margin: (x) => inr(x, 1), pct: (x) => pc(x, 1), total: (x) => inr(x), ad: (x) => inr(x), tacos: (x) => pc(x, 1), afterPct: (x) => pc(x, 1), totalAfter: (x) => inr(x), cover: (x) => (x == null ? '—' : x.toFixed(1) + 'x') };
  return `<div class="panel" style="display:grid;gap:12px">
    <div class="toolbar"><div class="row-flex"><input type="search" id="skuQ" placeholder="Search SKU or product" value="${esc(S.skuQ)}" aria-label="Search SKUs">
      <select id="skuF" aria-label="Filter"><option value="all">All SKUs</option><option value="loss">Losing money</option><option value="over">Overstocked (2.5x+)</option><option value="nocost">Missing cost</option></select></div>
      <span class="small muted">${list.length} of ${m.rows.length} SKUs · click a heading to sort</span></div>
    <div class="scroll" style="max-height:70vh;overflow:auto"><table><thead><tr>${SKU_COLS.map(([k2, l, n]) => `<th class="${n ? 'n' : ''}"><button data-k="${k2}">${l}${S.skuSort.k === k2 ? (S.skuSort.d > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead><tbody>
    ${list.map((x) => { const neg = (x.c.totalAfter ?? x.c.total) < 0; return `<tr class="${neg ? 'neg' : ''}"><td><strong>${esc(x.r.s || x.r.i)}</strong>${x.c.missingCost ? ' <span class="pill k-fix">no cost</span>' : ''}<br><span class="small muted">${esc(x.r.n)}</span></td>${SKU_COLS.slice(1).map(([k2]) => `<td class="n">${fm[k2](k2 === 'asp' ? x.r.asp : x.c[k2])}</td>`).join('')}</tr>`; }).join('')}
    <tr class="total"><td>Total</td><td class="n">${int(t.net)}</td><td class="n">${pc(t.retp)}</td><td class="n">${inr(t.gross / t.net)}</td><td class="n">${inr(t.NET / t.net, 1)}</td><td class="n">${inr(t.cogs / t.net, 1)}</td><td class="n">${inr(t.storu, 1)}</td><td class="n">${inr(t.before / t.net, 1)}</td><td class="n">${pc(t.beforePct)}</td><td class="n">${inr(t.before)}</td><td class="n">${t.ad ? inr(t.ad) : '—'}</td><td class="n">${t.ad ? pc(t.tacos) : '—'}</td><td class="n">${t.ad ? pc(t.afterPct) : '—'}</td><td class="n">${t.ad ? inr(t.after) : '—'}</td><td></td></tr>
    </tbody></table></div></div>`;
}
export function bindSku() {
  const q = $('#skuQ');
  q.oninput = () => { S.skuQ = q.value; const pos = q.selectionStart; ui.render(); const n = $('#skuQ'); n.focus(); n.setSelectionRange(pos, pos); };
  const f = $('#skuF');
  f.value = S.skuFilter;
  f.onchange = () => { S.skuFilter = f.value; ui.render(); };
  document.querySelectorAll('th button[data-k]').forEach((b) => { b.onclick = () => { const k = b.dataset.k; S.skuSort = S.skuSort.k === k ? { k, d: -S.skuSort.d } : { k, d: k === 's' ? 1 : -1 }; ui.render(); }; });
}

const GROUPS = [
  ['Ads', 'cut-hard', 'Cut hard or pause', 'Ads cost more per unit than the SKU earns even before storage.'],
  ['Ads', 'cut', 'Cut ad spend', 'Low margin after ads and high TACOS.'],
  ['Ads', 'scale', 'Scale up', 'Healthy margin after ads, TACOS under 7%, and enough stock.'],
  ['Ads', 'hold', 'Hold', 'Keep spend as it is; no bid raises.'],
  ['Ads', 'review', 'Review by hand', 'Too few units to judge.'],
  ['Price', 'fix', 'Fix price or cost', 'Loses money before storage.'],
  ['Price', 'raise', 'Raise price (small steps)', 'Strong demand or a price that slipped. Past rises of 5%+ cut units by about a quarter, so stay at or under 5%.'],
  ['Price', 'test', 'Clearance price test', 'Heavy ageing storage. Past cuts lifted units only slightly, so test for 14 days and compare weekday to weekday.'],
  ['Data', 'fix', 'Fill in data', 'Needed before these SKUs can be judged.'],
];
export function viewActions(m) {
  const prev = prevOf(m), f = factorOf(m);
  const A = core.actions(AR(m), f, rowsOf(prev), factorOf(prev));
  const filt = S.actFilter, show = A.filter((a) => filt === 'all' || a.area === filt);
  const save = A.filter((a) => a.save > 0).reduce((s, a) => s + a.save, 0);
  const counts = (area) => A.filter((a) => a.area === area).length;
  let h = `<div style="display:grid;gap:14px"><div class="toolbar"><div class="row-flex" role="group" aria-label="Filter actions">
    ${['all', 'Ads', 'Price', 'Data'].map((k) => `<button class="chip" data-af="${k}" aria-pressed="${filt === k}">${k === 'all' ? 'All' : k} (${k === 'all' ? A.length : counts(k)})</button>`).join('')}</div>
    <span class="small muted">${m.adsTotal ? '' : 'Ad actions need the month’s ad spend. '}${save > 0 ? 'Ad cuts free up about ' + lakh(save) + ' a month at this volume.' : ''}</span></div>`;
  if (!m.adsTotal || !(m.assocTotal > 0)) h += `<div class="banner note"><span class="small">Ad actions appear once ad spend by product is added for ${esc(m.label)} (upload a Product ID + Spend sheet).</span></div>`;
  if (!prev) h += `<div class="banner note"><span class="small">Price-raise checks compare with last month; save an earlier month to turn them on.</span></div>`;
  h += `<div class="groups">`;
  GROUPS.forEach(([area, kind, title, desc]) => {
    const g = show.filter((a) => a.area === area && a.kind === kind);
    if (!g.length) return;
    g.sort((a, b) => (b.ad || 0) - (a.ad || 0) || b.net - a.net);
    h += `<section class="panel" style="display:grid;gap:8px"><div class="row-flex" style="justify-content:space-between"><h3><span class="pill k-${kind}">${area}</span> ${title} · ${g.length}</h3><span class="small muted">${desc}</span></div>
      <div class="scroll"><table><thead><tr><th>SKU</th><th>Action</th><th>Why</th><th class="n">Units</th><th class="n">ASP</th><th class="n">TACOS</th><th class="n">After ads</th><th>Stock</th></tr></thead><tbody>
      ${g.map((a) => `<tr><td><strong>${esc(a.s)}</strong><br><span class="small muted">${esc(a.n)}</span></td><td>${esc(a.action)}</td><td class="small">${esc(a.why)}</td><td class="n">${int(a.net)}${a.uchg != null ? `<br><span class="small muted">${a.uchg >= 0 ? '+' : ''}${(a.uchg * 100).toFixed(0)}%</span>` : ''}</td><td class="n">${inr(a.asp)}</td><td class="n">${pc(a.tacos)}</td><td class="n">${pc(a.afterPct, 0)}<br><span class="small muted">${a.totalAfter == null ? '' : lakh(a.totalAfter)}</span></td><td class="small">${esc(a.label)}</td></tr>`).join('')}
      </tbody></table></div></section>`;
  });
  if (!show.length) h += `<div class="panel empty">No actions for this filter.</div>`;
  h += `</div><p class="small muted" style="margin:0">Rules: keep each SKU's TACOS below its margin before ads with at least 10% left over; overstocked SKUs are judged on margin before storage; bid raises stay within 10% for sauce pans and 15% elsewhere; no extra spend on colander and chopsticks.</p></div>`;
  return h;
}
export function bindActions() { document.querySelectorAll('[data-af]').forEach((b) => { b.onclick = () => { S.actFilter = b.dataset.af; ui.render(); }; }); }

export function viewCosts() {
  if (!S.costsLoaded) return `<div class="panel empty">Loading cost master…</div>`;
  const m = current();
  const ids = new Set(Object.keys(S.costs));
  if (m) m.rows.forEach((r) => ids.add(r.i));
  const inMonth = {};
  if (m) m.rows.forEach((r) => { inMonth[r.i] = r; });
  let list = [...ids].map((id) => { const c = S.costs[id] || {}, r = inMonth[id] || {}; return { id, sku: c.sku || r.s || '', name: c.name || r.n || '', cs: c.cs, sold: r.so ? r.so - r.re : null }; });
  const q = S.costQ.toLowerCase();
  if (q) list = list.filter((x) => (x.sku + ' ' + x.name + ' ' + x.id).toLowerCase().includes(q));
  list.sort((a, b) => ((a.cs == null) - (b.cs == null)) * -1 || (b.sold || 0) - (a.sold || 0));
  const nEdits = Object.keys(S.costEdits).length;
  return `<div class="panel" style="display:grid;gap:12px">
    <div class="toolbar"><div><h2>Landed cost per unit (CS)</h2><p class="small muted" style="margin:4px 0 0">Used for every month you add. Re-upload or re-save a month to apply new costs to it.</p></div>
    <div class="row-flex"><input type="search" id="costQ" placeholder="Search" value="${esc(S.costQ)}" aria-label="Search costs"><button class="btn primary" id="costSave" ${nEdits ? '' : 'disabled'}>Save ${nEdits || ''} change${nEdits === 1 ? '' : 's'}</button></div></div>
    <div class="scroll" style="max-height:70vh;overflow:auto"><table><thead><tr><th>Item ID</th><th>SKU</th><th>Product</th><th class="n">${m ? esc(monShort(m.month)) + ' units' : 'Units'}</th><th class="n">CS (₹)</th></tr></thead><tbody>
    ${list.map((x) => { const v = S.costEdits[x.id] != null ? S.costEdits[x.id] : x.cs; return `<tr class="${x.cs == null && S.costEdits[x.id] == null ? 'neg' : ''}"><td class="mono small">${esc(x.id)}</td><td><strong>${esc(x.sku || '—')}</strong></td><td class="small">${esc(x.name)}</td><td class="n">${x.sold == null ? '—' : int(x.sold)}</td><td class="n"><input class="cs" type="number" step="0.01" min="0" data-id="${esc(x.id)}" id="cs-${esc(x.id)}" value="${v == null ? '' : v}" aria-label="Cost for ${esc(x.sku || x.id)}"></td></tr>`; }).join('')}
    </tbody></table></div></div>`;
}
export function bindCosts(onSave) {
  const q = $('#costQ');
  if (q) q.oninput = () => { S.costQ = q.value; const pos = q.selectionStart; ui.render(); const n = $('#costQ'); n.focus(); n.setSelectionRange(pos, pos); };
  document.querySelectorAll('input.cs').forEach((inp) => {
    inp.onchange = () => {
      const v = parseFloat(inp.value);
      if (isFinite(v) && v >= 0) S.costEdits[inp.dataset.id] = Math.round(v * 100) / 100; else delete S.costEdits[inp.dataset.id];
      const b = $('#costSave'), n = Object.keys(S.costEdits).length;
      if (b) { b.disabled = !n; b.textContent = 'Save ' + (n || '') + ' change' + (n === 1 ? '' : 's'); }
    };
  });
  const s = $('#costSave');
  if (s) s.onclick = onSave;
}

const HOW = { name: ['From campaign name', 'k-scale'], saved: ['Saved mapping', 'k-hold'], guess: ['Guess, please check', 'k-cut'], none: ['Add SKUs', 'k-fix'], edited: ['Edited', 'k-test'] };
export function viewSl(m) {
  if (!m.sl) return `<div class="panel empty">No SL banner sheet or display ads spend added for ${esc(m.label)} yet. Use “SL banner and display ads” above.</div>`;
  const a = ALLOC(m), f = factorOf(m), t = TT(m), dsp = a.display;
  const plr = Math.max(0, (m.adsTotal || 0) - a.slTotal);
  const calc = a.rows.map((r) => ({ r, c: core.calcRow(r, f) }));
  const baseTot = calc.reduce((s, x) => s + (x.c.adBase || 0), 0);
  let h = `<div style="display:grid;gap:16px">`;
  h += `<div class="row-flex" style="justify-content:space-between"><h2>${esc(m.label)}: SL banner and display ads by SKU</h2><span class="small muted">${m.sl.source ? esc(m.sl.source) + ' · ' + esc(m.sl.from || '') + ' to ' + esc(m.sl.to || '') : 'No ads report added'}</span></div>`;
  if (!(m.assocTotal > 0) && plr > 0) h += `<div class="banner err"><span class="small">Product listing and recommendation spend (${lakh(plr)}) is not split by product yet, so SKU TACOS leave it out. Upload a Product ID + Spend sheet in “Ad spend for the month” to fill it in.</span></div>`;
  h += `<div class="kpis">
    ${kpi('Product listing + recommendation', lakh(plr), m.sl.pl != null ? 'listing ' + lakh(m.sl.pl) + ' · recommendation ' + lakh(m.sl.rec) : '')}
    ${kpi('SL banner', lakh(a.slTotal), a.unalloc ? '<span style="color:var(--bad)">' + lakh(a.unalloc) + ' not matched to SKUs</span>' : a.camps.length + ' campaigns, all matched')}
    ${kpi('Display ads', lakh(dsp), dsp ? 'split by sales share' : 'none this month')}
    ${kpi('Total ad spend', lakh(t.ad), 'TACOS ' + pc(t.tacos) + ' on payout inflow · ' + pc(t.gross ? t.ad / t.gross : null) + ' on sales')}
    ${kpi('TACOS without SL and display', pc(t.inf ? baseTot / t.inf : null), 'product listing + recommendation only')}
  </div>`;
  h += `<section class="panel" style="display:grid;gap:8px"><div class="row-flex" style="justify-content:space-between"><h3>SL banner campaigns</h3><span class="small muted">SKU codes separated by commas. A campaign's spend is shared by its SKUs in proportion to their sales.</span></div>
    <div class="scroll"><table><thead><tr><th>Campaign</th><th class="n">Spend</th><th>SKUs in campaign</th><th>Split</th></tr></thead><tbody>
    ${a.camps.map((c, k) => { const how = HOW[c.how] || HOW.edited; return `<tr class="${c.unalloc ? 'neg' : ''}"><td><strong>${esc(c.name)}</strong><br><span class="small muted">ID ${esc(c.id)}</span> <span class="pill ${how[1]}">${how[0]}</span></td><td class="n">${inr(c.spend)}</td>
      <td style="min-width:220px"><input type="text" class="slsk" data-k="${k}" id="slsk-${k}" value="${esc((c.skus || []).join(', '))}" aria-label="SKUs in ${esc(c.name)}" style="width:100%;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:6px;padding:6px 8px;font:13px var(--f-mono)">${c.missing.length ? `<div class="small" style="color:var(--bad);margin-top:4px">No sales this month: ${esc(c.missing.join(', '))}</div>` : ''}</td>
      <td class="small">${c.split.length ? c.split.slice().sort((x, y) => y.v - x.v).map((x) => `${esc(x.s)} ${inr(x.v)} <span class="muted">(${pc(x.share, 0)})</span>`).join('<br>') : '<span style="color:var(--bad)">Not split: add SKUs that sold</span>'}</td></tr>`; }).join('') || '<tr><td colspan="4" class="muted">No SL banner campaigns in the report.</td></tr>'}
    </tbody></table></div></section>`;
  const list = calc.filter((x) => x.c.ad > 0 || x.r.g > 0).sort((p, q) => (q.c.ad || 0) - (p.c.ad || 0));
  h += `<section class="panel" style="display:grid;gap:8px"><div class="row-flex" style="justify-content:space-between"><h3>TACOS by SKU</h3><span class="small muted">TACOS = all ad spend ÷ payout inflow, as in the SKU P&amp;L tab.</span></div>
    <div class="scroll" style="max-height:70vh;overflow:auto"><table><thead><tr><th>SKU</th><th class="n">Sales</th><th class="n">Sales share</th><th class="n">Listing + rec.</th><th class="n">SL banner</th><th class="n">Display</th><th class="n">Total ads</th><th class="n">TACOS before</th><th class="n">TACOS now</th></tr></thead><tbody>
    ${list.map((x) => `<tr><td><strong>${esc(x.r.s || x.r.i)}</strong><br><span class="small muted">${esc(x.r.n)}</span></td><td class="n">${inr(x.r.g)}</td><td class="n">${pc(a.sales ? x.r.g / a.sales : null, 2)}</td><td class="n">${inr(x.c.adBase)}</td><td class="n">${x.c.xs ? inr(x.c.xs) : '—'}</td><td class="n">${x.c.xd ? inr(x.c.xd) : '—'}</td><td class="n"><strong>${inr(x.c.ad)}</strong></td><td class="n">${pc(x.c.tacosBase)}</td><td class="n" style="color:${x.c.tacos > 0.10 ? 'var(--bad)' : 'inherit'}"><strong>${pc(x.c.tacos)}</strong></td></tr>`).join('')}
    <tr class="total"><td>Total${a.unalloc ? ' (incl. ' + lakh(a.unalloc) + ' SL not matched)' : ''}</td><td class="n">${inr(a.sales)}</td><td class="n">100%</td><td class="n">${inr(baseTot)}</td><td class="n">${inr(a.slTotal)}</td><td class="n">${inr(dsp)}</td><td class="n">${inr(t.ad)}</td><td class="n">${pc(t.inf ? baseTot / t.inf : null)}</td><td class="n">${pc(t.tacos)}</td></tr>
    </tbody></table></div></section>`;
  h += `<p class="small muted" style="margin:0">Sales are each SKU's sales at selling price in this P&amp;L (before returns). "TACOS before" is listing and recommendation spend only. Mapping edits are saved with the month and remembered for next time.</p></div>`;
  return h;
}
export function bindSl(knownSkusFn) {
  document.querySelectorAll('input.slsk').forEach((inp) => {
    inp.onchange = () => {
      const m = current();
      if (!m || !m.sl) return;
      const c = m.sl.banner[+inp.dataset.k];
      if (!c) return;
      const known = knownSkusFn(m);
      c.skus = inp.value.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean).map((s) => known[s.toUpperCase()] || s.toUpperCase());
      c.how = 'edited'; m.adsDirty = true;
      ui.render();
    };
  });
}

import * as XLSX from 'xlsx';
import { core, prevOf, factorOf, AR, rowsOf, TT, slBanner, invCharges } from './model.js';
import { MON } from './format.js';

export function buildWorkbook(m) {
  const prev = prevOf(m), f = factorOf(m), pf = factorOf(prev);
  const pMap = {};
  rowsOf(prev).forEach((r) => { pMap[r.i] = r; });
  const ms = MON[+m.month.slice(5) - 1], ps = prev ? MON[+prev.month.slice(5) - 1] : 'Prev';
  const yy = m.month.slice(2, 4), pyy = prev ? prev.month.slice(2, 4) : '';
  const H = ['Item ID', 'SKU', 'SOLD', 'RETURN', 'NET SOLD', 'Return %', 'INFLOW', 'REFUND COST', 'NET', 'NET/UNIT', 'CS', 'NO ADS MARGIN%', 'Upfront Storage Cost', 'Ageing Storage Cost', ms + ' Storage/Unit', ps + ' Storage Cost', 'TOTAL CS', '% CHANGE IN STORAGE', 'MARGIN', 'TOTAL', 'ASP', ms + ' % ON SP', ps + ' % ON SP', 'Ad Spend', 'PL + REC Spend', 'SL Banner Spend', 'Display Spend', 'Ads/Unit', 'Prev. Tacos', 'TACOS', 'Margin (After Ads)', 'Total (After Ads)', ms + ' % ON SP (After Ads)', 'Stock Info (' + ps + ' ' + pyy + ')', 'Stock Info (' + ms + ' ' + yy + ')'];
  const data = [H];
  AR(m).forEach((r) => {
    const c = core.calcRow(r, f), p = pMap[r.i], pc_ = p ? core.calcRow(p, pf) : null;
    data.push([+r.i || r.i, r.s || '', r.so, r.re, c.net, c.retp, r.inf, r.ref, c.NET, c.netu, r.cs, c.noads, c.up, r.ag, c.storu, pc_ ? pc_.storu : '', c.tcs, pc_ && pc_.storu ? (c.storu - pc_.storu) / pc_.storu : '', c.margin, c.total, r.asp, c.pct, pc_ ? pc_.pct : '', c.ad == null ? '' : c.ad, c.adBase == null ? '' : c.adBase, c.xs || 0, c.xd || 0, c.adsu == null ? '' : c.adsu, pc_ && pc_.tacos != null ? pc_.tacos : '', c.tacos == null ? '' : c.tacos, c.after == null ? '' : c.after, c.totalAfter == null ? '' : c.totalAfter, c.afterPct == null ? '' : c.afterPct, pc_ ? pc_.label : '', c.label]);
  });
  const ws = XLSX.utils.aoa_to_sheet(data);
  const pctCols = [5, 11, 17, 21, 22, 28, 29, 32], moneyCols = [6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 18, 19, 20, 23, 24, 25, 26, 27, 30, 31];
  const rng = XLSX.utils.decode_range(ws['!ref']);
  for (let R = 1; R <= rng.e.r; R++) {
    pctCols.forEach((C) => { const a = XLSX.utils.encode_cell({ r: R, c: C }); if (ws[a] && typeof ws[a].v === 'number') ws[a].z = '0.0%'; });
    moneyCols.forEach((C) => { const a = XLSX.utils.encode_cell({ r: R, c: C }); if (ws[a] && typeof ws[a].v === 'number') ws[a].z = '#,##0.00'; });
  }
  ws['!cols'] = H.map((h, i) => ({ wch: i < 2 ? 16 : Math.max(10, Math.min(18, h.length + 2)) }));
  ws['!autofilter'] = { ref: ws['!ref'] };
  const t = TT(m), pt = prev ? TT(prev) : null;
  const sum = [[m.label + ' — Blinkit SKU P&L'], ['Source', m.source || ''], ['Ad spend source', m.adsSource || 'Not added'], ['SL banner spend', slBanner(m) || 0], ['Display ads spend', (m.sl && +m.sl.display) || 0], [], ['Metric', m.label, prev ? prev.label : 'Previous', 'Change']];
  const L = [['Units sold (gross)', t.so, pt && pt.so], ['Net units sold', t.net, pt && pt.net], ['Return %', t.retp, pt && pt.retp, 1], ['Sales at ASP (₹)', t.gross, pt && pt.gross], ['Payout inflow (₹)', t.inf, pt && pt.inf], ['NET after refunds (₹)', t.NET, pt && pt.NET], ['Storage, upfront + ageing (₹)', t.storage, pt && pt.storage], ['Storage per net unit (₹)', t.storu, pt && pt.storu], ['Margin before ads (₹)', t.before, pt && pt.before], ['Margin before ads %', t.beforePct, pt && pt.beforePct, 1], ['Ad spend (₹)', t.ad, pt && pt.ad], ['TACOS', t.tacos, pt && pt.tacos, 1], ['Margin after ads (₹)', t.after, pt && pt.after], ['Margin after ads %', t.afterPct, pt && pt.afterPct, 1]];
  L.forEach(([a, b, c, isPct]) => sum.push([a, b, c == null ? '' : c, c == null || c === '' ? '' : isPct ? (b - c) : (c ? b / c - 1 : '')]));
  sum.push([], ['Payout breakup (Blinkit)', 'Amount (₹)']);
  (m.breakup || []).forEach((b) => sum.push([(b.code ? b.code + ' ' : '') + b.label, b.amount]));
  if (m.netPayout != null) {
    const inv = invCharges(m), gadj = m.basis === 'exgst' ? (m.gstAdj || 0) : 0;
    sum.push(['Net payout in this cycle', m.netPayout], ['Payout before inventory charges', m.netPayout - inv], ['Less GST (output GST on sales, net of GST on fees)', -gadj], ['P&L NET total (inflow + refunds)', t.NET], ['Difference', t.NET - (m.netPayout - inv - gadj)]);
  }
  const ws2 = XLSX.utils.aoa_to_sheet(sum);
  ws2['!cols'] = [{ wch: 44 }, { wch: 18 }, { wch: 18 }, { wch: 12 }];
  const A = core.actions(AR(m), f, rowsOf(prev), pf);
  const ad = [['SKU', 'Item ID', 'Product', 'Area', 'Action', 'Why', 'Net units', 'ASP', 'Margin before ads %', 'Margin after ads %', 'TACOS', 'Ad spend', 'Total after ads', 'Stock cover']];
  A.forEach((a) => ad.push([a.s, +a.i || a.i, a.n, a.area, a.action, a.why, a.net, a.asp, a.pct, a.afterPct == null ? '' : a.afterPct, a.tacos == null ? '' : a.tacos, a.ad == null ? '' : a.ad, a.totalAfter == null ? '' : a.totalAfter, a.label]));
  const ws3 = XLSX.utils.aoa_to_sheet(ad);
  ws3['!cols'] = [{ wch: 16 }, { wch: 11 }, { wch: 40 }, { wch: 8 }, { wch: 44 }, { wch: 60 }, { wch: 9 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 11 }, { wch: 12 }, { wch: 14 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws2, 'Summary');
  XLSX.utils.book_append_sheet(wb, ws, ms + ' ' + m.month.slice(0, 4));
  XLSX.utils.book_append_sheet(wb, ws3, 'Actions');
  if ((m.storageOnly || []).length) {
    const so = [['Item ID', 'SKU', 'Product', 'Ageing storage (₹)', 'Stock at month end']];
    m.storageOnly.forEach((x) => so.push([+x.i || x.i, x.s, x.n, x.ag, x.st]));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(so), 'No sales, storage only');
  }
  return wb;
}

export function downloadWorkbook(m) {
  const wb = buildWorkbook(m);
  XLSX.writeFile(wb, 'Blinkit_PnL_' + MON[+m.month.slice(5) - 1] + m.month.slice(0, 4) + '.xlsx');
}

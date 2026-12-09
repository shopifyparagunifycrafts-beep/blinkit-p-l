/* Ad inputs: manual total, product spend sheet (.csv/.xlsx), and Blinkit's ads report (.xls/.xlsx).
   Hector is not available outside Claude, so these three inputs replace it. */
import * as XLSX from 'xlsx';
import { core, S, knownSkus } from './model.js';

/** Product ID (or Item ID) + Spend sheet -> { byPid, sum, count } */
export async function readAdSpendSheet(file, rows) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const data = XLSX.utils.sheet_to_json(ws, { defval: null });
  if (!data.length) throw new Error('the sheet is empty');
  const keys = Object.keys(data[0]);
  const kP = keys.find((k) => /product.?id|^pid$/i.test(k));
  const kI = keys.find((k) => /item.?id/i.test(k));
  const kS = keys.find((k) => /spend|cost/i.test(k));
  if (!kS || !(kP || kI)) throw new Error('it needs a Product ID (or Item ID) column and a Spend column');
  const i2p = {};
  rows.forEach((r) => { i2p[r.i] = r.p; });
  const byPid = {};
  let sum = 0;
  data.forEach((r) => {
    const v = core.num(r[kS]);
    const pid = kP ? String(r[kP]).replace(/\.0+$/, '') : i2p[String(r[kI]).replace(/\.0+$/, '')];
    if (!pid || pid === 'null') return;
    byPid[pid] = (byPid[pid] || 0) + v;
    sum += v;
  });
  return { byPid, sum, count: Object.keys(byPid).length };
}

export function isoDate(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 864e5)); return d.toISOString().slice(0, 10); }
  const s = String(v).trim();
  let x = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/.exec(s);
  if (x) return x[3] + '-' + x[2].padStart(2, '0') + '-' + x[1].padStart(2, '0');
  x = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return x ? x[0] : '';
}

export async function readAdsReport(file, month) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', sheets: ['BANNER_LISTING', 'PRODUCT_LISTING', 'PRODUCT_RECOMMENDATION'] });
  const get = (n) => (wb.Sheets[n] ? XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: null, raw: true }) : []);
  const B = get('BANNER_LISTING'), PL = get('PRODUCT_LISTING'), RC = get('PRODUCT_RECOMMENDATION');
  if (!B.length && !PL.length) throw new Error('it has no BANNER_LISTING or PRODUCT_LISTING sheet');
  const SP = 'Estimated Budget Consumed';
  let from = '', to = '', outside = 0;
  const keep = (r) => {
    const d = isoDate(r['Date']);
    if (!d) return true;
    if (month && d.slice(0, 7) !== month) { outside++; return false; }
    if (!from || d < from) from = d;
    if (!to || d > to) to = d;
    return true;
  };
  const sum = (rows) => rows.filter(keep).reduce((a, r) => a + core.num(r[SP]), 0);
  const pl = sum(PL), rec = sum(RC);
  const camps = {};
  B.filter(keep).forEach((r) => {
    const id = String(r['Campaign ID'] == null ? '' : r['Campaign ID']).replace(/\.0+$/, '');
    if (!id) return;
    const c = camps[id] || (camps[id] = { id, name: String(r['Campaign Name'] || '').trim(), spend: 0 });
    c.spend += core.num(r[SP]);
  });
  const banner = Object.values(camps).map((c) => ({ ...c, spend: Math.round(c.spend * 100) / 100 })).filter((c) => c.spend > 0).sort((a, b) => b.spend - a.spend);
  return { from, to, pl: Math.round(pl * 100) / 100, rec: Math.round(rec * 100) / 100, banner, outside };
}

const SL_CATS = [[/kad(h)?ai/i, /kad(h)?ai/i], [/sauce\s*pan/i, /sauce\s*pan/i], [/spoon/i, /spoon/i], [/tawa|appe/i, /dosa tawa|appe/i], [/bar\s*set/i, /bar set|cocktail|bar shaker/i], [/kitchen\s*tool/i, /ladle|spatula|turner|skimmer|kitchen tool/i]];

export function seedSkus(c, m) {
  const saved = S.slmap[c.id];
  if (saved && (saved.skus || []).length) return { skus: saved.skus.slice(), how: 'saved' };
  const known = knownSkus(m);
  const rest = String(c.name || '').replace(/^\s*SL\s*-?\s*/i, '');
  const hit = rest.split(/\s+-\s*|\s*-\s+/).map((t) => known[t.trim().toUpperCase()]).filter(Boolean);
  if (hit.length) return { skus: hit, how: 'name' };
  for (const [k, re] of SL_CATS) if (k.test(rest)) return { skus: (m.rows || []).filter((r) => r.s && r.g > 0 && re.test(r.n || '')).map((r) => r.s), how: 'guess' };
  return { skus: [], how: 'none' };
}

/* App state and month-model helpers (ported unchanged from the artifact). */
import { pnlCore } from './pnlCore.js';

export const core = pnlCore();

export const S = {
  slmap: {}, user: null, allowed: null, months: {}, costs: {}, costsLoaded: false, sel: null, preview: null,
  tab: 'summary', skuSort: { k: 'inf', d: -1 }, skuQ: '', skuFilter: 'all', actFilter: 'all', costQ: '', costEdits: {},
  monthsLoaded: false, loadNote: '', banner: null, saving: false,
};

export const monthKeys = () => Object.keys(S.months).sort();
export const current = () => (S.sel === 'preview' ? S.preview : S.months[S.sel] || null);
export const prevOf = (m) => { const ks = monthKeys().filter((k) => k < m.month); return ks.length ? S.months[ks[ks.length - 1]] : null; };
export const slBanner = (m) => (m && m.sl && m.sl.banner ? m.sl.banner.reduce((a, c) => a + (+c.spend || 0), 0) : 0);

/* Product listing + recommendation spend is split per product and scaled to its real total.
   When an ads report gave SL banner spend, that banner spend is taken out first and split by SL campaign instead. */
export function factorOf(m) {
  if (!m) return 0;
  const base = (m.adsTotal || 0) - slBanner(m);
  if (m.assocTotal > 0 && base > 0) return base / m.assocTotal;
  return 0;
}
export const ALLOC = (m) => core.slAllocate((m && m.rows) || [], m && m.sl);
export const AR = (m) => ALLOC(m).rows;
export const TT = (m) => { const a = ALLOC(m); return core.totals(a.rows, factorOf(m), m.adsTotal, a.unalloc, (m.sl && +m.sl.display) || 0); };
export const rowsOf = (m) => (m ? AR(m) : []);
export const invCharges = (m) => (m.breakup || []).filter((b) => /Upfront Storage|Recall|Storage Charge|Courier/i.test(b.label)).reduce((a, b) => a + b.amount, 0);

export function knownSkus(m) {
  const k = {};
  Object.values(S.costs).forEach((x) => { if (x && x.sku) k[String(x.sku).toUpperCase()] = x.sku; });
  (m.rows || []).forEach((r) => { if (r.s) k[String(r.s).toUpperCase()] = r.s; });
  return k;
}

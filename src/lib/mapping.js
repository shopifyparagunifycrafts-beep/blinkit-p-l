/* Pure mapping between the app's month model (same shape as the artifact's saved docs)
   and the Supabase tables. Shared by the browser app and scripts/import-from-artifact.js. */

const MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monLabel = (m) => { const [y, mm] = m.split('-'); return MONTHS_FULL[+mm - 1] + ' ' + y; };

const nn = (v) => (v == null || v === '' ? null : v);

/** App model -> arguments of rpc('save_month', ...) */
export function modelToPayload(m) {
  const sl = m.sl || null;
  return {
    p_month: {
      month: m.month,
      basis: m.basis || '',
      net_payout: nn(m.netPayout),
      customer_payable_gross: nn(m.customerPayableGross),
      returns_gross: nn(m.returnsGross),
      gst_adj: m.gstAdj || 0,
      last_stock_date: m.lastStockDate || '',
      breakup: m.breakup || [],
      warnings: m.warnings || [],
      ad_total: nn(m.adsTotal),
      display_spend: sl ? +sl.display || 0 : 0,
      source: m.source || '',
      ads_source: m.adsSource || '',
      assoc_total: nn(m.assocTotal),
      out_tax: m.outTax || 0,
      fee_gst: m.feeGst || 0,
      sl_meta: sl ? { source: sl.source || '', from: sl.from || '', to: sl.to || '', pl: sl.pl == null ? null : sl.pl, rec: sl.rec == null ? null : sl.rec } : null,
    },
    p_rows: (m.rows || []).map((r) => ({
      item_id: String(r.i), sku: r.s || '', product_id: r.p || '', name: r.n || '',
      so: r.so || 0, re: r.re || 0, inf: r.inf || 0, ref: r.ref || 0, cs: r.cs == null ? null : r.cs,
      ag: r.ag || 0, g: r.g || 0, rg: r.rg || 0, asp: r.asp || 0, pr: r.pr == null ? null : r.pr,
      ad_assoc: r.as == null ? null : r.as, st: r.st == null ? null : r.st, stl: r.stl || null,
    })),
    p_storage: (m.storageOnly || []).map((x) => ({ item_id: String(x.i), sku: x.s || '', name: x.n || '', ag: x.ag || 0, st: x.st == null ? null : x.st })),
    p_campaigns: sl ? (sl.banner || []).map((c) => ({ campaign_id: String(c.id), campaign: c.name || '', spend: c.spend || 0, skus: c.skus || [], how: c.how || '' })) : [],
  };
}

/** Rows from the tables -> app model */
export function tablesToModel(mo, rows, storage, camps) {
  const sl = mo.sl_meta
    ? {
        source: mo.sl_meta.source || '', from: mo.sl_meta.from || '', to: mo.sl_meta.to || '',
        pl: mo.sl_meta.pl, rec: mo.sl_meta.rec, display: +mo.display_spend || 0,
        banner: (camps || []).map((c) => ({ id: c.campaign_id, name: c.campaign, spend: +c.spend, skus: c.skus || [], how: c.how || '' })).sort((a, b) => b.spend - a.spend),
      }
    : null;
  const num = (v) => (v == null ? v : +v);
  return {
    id: mo.id,
    month: mo.month, label: monLabel(mo.month), source: mo.source || '',
    rows: (rows || []).map((r) => ({
      i: r.item_id, s: r.sku, p: r.product_id, n: r.name, so: +r.so, re: +r.re, inf: +r.inf, ref: +r.ref,
      cs: num(r.cs), ag: +r.ag, g: +r.g, rg: +r.rg, asp: +r.asp, pr: num(r.pr), as: num(r.ad_assoc), st: num(r.st),
      ...(r.stl ? { stl: r.stl } : {}),
    })).sort((a, b) => b.inf - a.inf),
    storageOnly: (storage || []).map((x) => ({ i: x.item_id, s: x.sku, n: x.name, ag: +x.ag, st: num(x.st) })).sort((a, b) => b.ag - a.ag),
    breakup: mo.breakup || [], warnings: mo.warnings || [],
    netPayout: num(mo.net_payout), customerPayableGross: num(mo.customer_payable_gross), returnsGross: num(mo.returns_gross),
    adsTotal: num(mo.ad_total), assocTotal: num(mo.assoc_total), adsSource: mo.ads_source || '', sl,
    basis: mo.basis || '', gstAdj: +mo.gst_adj || 0, outTax: +mo.out_tax || 0, feeGst: +mo.fee_gst || 0, lastStockDate: mo.last_stock_date || '',
    savedAt: (mo.updated_at || '').slice(0, 10),
  };
}

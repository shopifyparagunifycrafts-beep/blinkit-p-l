/* Data layer over Supabase. Every call throws a readable Error on failure; callers surface it in the UI. */
import { supabase } from './supabase.js';
import { modelToPayload, tablesToModel } from './mapping.js';

function fail(what, error) {
  const e = new Error(what + ': ' + (error.message || error.code || 'unknown error'));
  e.code = error.code;
  throw e;
}

async function fetchAll(table, order) {
  const out = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await supabase.from(table).select('*').order(order, { ascending: true }).range(from, from + size - 1);
    if (error) fail('Could not load ' + table, error);
    out.push(...data);
    if (data.length < size) break;
  }
  return out;
}

export async function checkAllowed() {
  const { data, error } = await supabase.from('app_users').select('user_id').limit(1);
  if (error) fail('Could not check access', error);
  return data.length > 0;
}

export async function loadMonths() {
  const [months, rows, storage, camps] = await Promise.all([
    fetchAll('months', 'month'), fetchAll('month_rows', 'id'), fetchAll('storage_only', 'id'), fetchAll('ad_sl_campaigns', 'id'),
  ]);
  const by = (list) => list.reduce((m, r) => ((m[r.month_id] || (m[r.month_id] = [])).push(r), m), {});
  const R = by(rows), SO = by(storage), C = by(camps);
  const out = {};
  for (const mo of months) out[mo.month] = tablesToModel(mo, R[mo.id], SO[mo.id], C[mo.id]);
  return out;
}

export async function saveMonth(m) {
  const { error } = await supabase.rpc('save_month', modelToPayload(m));
  if (error) fail('Saving ' + m.label + ' failed', error);
}

export async function deleteMonth(month) {
  const { error } = await supabase.from('months').delete().eq('month', month);
  if (error) fail('Deleting ' + month + ' failed', error);
}

export async function loadCosts() {
  const rows = await fetchAll('cost_master', 'item_id');
  const out = {};
  rows.forEach((r) => { out[r.item_id] = { sku: r.sku, pid: r.product_id, name: r.name, cs: r.cs == null ? null : +r.cs }; });
  return out;
}

export async function saveCosts(items) {
  const payload = Object.entries(items).map(([item_id, v]) => ({ item_id, sku: v.sku || '', product_id: v.pid || '', name: v.name || '', cs: v.cs }));
  const { error } = await supabase.from('cost_master').upsert(payload, { onConflict: 'item_id' });
  if (error) fail('Could not save costs', error);
}

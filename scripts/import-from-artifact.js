#!/usr/bin/env node
/* One-time import of the artifact's saved months + cost master into Supabase.

   Usage:
     node --env-file=.env scripts/import-from-artifact.js path/to/blinkit-pnl-export.json [--dry-run]

   Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment (see .env.example).
   The service-role key bypasses RLS; it is used only by this script and never ships to the browser.

   Safe to re-run: months are replaced atomically (same save_month RPC the app uses), costs are upserted. */
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { modelToPayload } from '../src/lib/mapping.js';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const file = args.find((a) => !a.startsWith('--'));
if (!file) { console.error('Usage: node --env-file=.env scripts/import-from-artifact.js <export.json> [--dry-run]'); process.exit(2); }

const data = JSON.parse(readFileSync(file, 'utf8'));
const months = (data.months || []).filter((m) => m && m.month).sort((a, b) => a.month.localeCompare(b.month));
const costs = data.costs || {};
const slmap = data.slmap || {};
if (!months.length && !Object.keys(costs).length) { console.error('The file has no months and no costs. Is it the Export JSON from the artifact?'); process.exit(2); }

const r2 = (n) => Math.round((+n || 0) * 100) / 100;
const sumNet = (rows) => r2((rows || []).reduce((a, r) => a + (+r.inf || 0) + (+r.ref || 0), 0));

console.log(`Read ${months.length} months and ${Object.keys(costs).length} costs from ${file}${dry ? ' (dry run, nothing will be written)' : ''}`);
if (dry) {
  for (const m of months) console.log(`  ${m.month}: ${m.rows.length} rows, ${(m.storageOnly || []).length} storage-only, netPayout ${m.netPayout ?? 'n/a'}, NET(sum) ${sumNet(m.rows)}`);
  process.exit(0);
}

const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (see .env.example).'); process.exit(2); }
const sb = createClient(url, key, { auth: { persistSession: false } });

let bad = 0;
const report = [];

for (const m of months) {
  const { error } = await sb.rpc('save_month', modelToPayload(m));
  if (error) { console.error(`✗ ${m.month}: ${error.message}`); bad++; continue; }
  const { data: mo, error: e1 } = await sb.from('months').select('id, net_payout, ad_total').eq('month', m.month).single();
  if (e1) { console.error(`✗ ${m.month}: read-back failed: ${e1.message}`); bad++; continue; }
  const [{ data: rows, error: e2 }, { count: soCount }, { count: campCount }] = await Promise.all([
    sb.from('month_rows').select('inf, ref').eq('month_id', mo.id).limit(5000),
    sb.from('storage_only').select('*', { count: 'exact', head: true }).eq('month_id', mo.id),
    sb.from('ad_sl_campaigns').select('*', { count: 'exact', head: true }).eq('month_id', mo.id),
  ]);
  if (e2) { console.error(`✗ ${m.month}: read-back failed: ${e2.message}`); bad++; continue; }
  const want = { rows: m.rows.length, so: (m.storageOnly || []).length, camps: m.sl ? (m.sl.banner || []).length : 0 };
  const netPayoutOk = (m.netPayout ?? null) === (mo.net_payout == null ? null : +mo.net_payout);
  const netSumOk = Math.abs(sumNet(rows) - sumNet(m.rows)) < 0.01;
  const ok = rows.length === want.rows && soCount === want.so && campCount === want.camps && netPayoutOk && netSumOk;
  if (!ok) bad++;
  report.push({ month: m.month, rows: `${rows.length}/${want.rows}`, storage_only: `${soCount}/${want.so}`, campaigns: `${campCount}/${want.camps}`, net_payout: `${mo.net_payout ?? 'n/a'} vs ${m.netPayout ?? 'n/a'}`, 'NET(sum)': `${sumNet(rows)} vs ${sumNet(m.rows)}`, result: ok ? 'OK' : 'MISMATCH' });
}

const ids = Object.keys(costs);
if (ids.length) {
  const payload = ids.map((id) => ({ item_id: id, sku: costs[id].sku || '', product_id: costs[id].pid || '', name: costs[id].name || '', cs: costs[id].cs ?? null }));
  for (let i = 0; i < payload.length; i += 500) {
    const { error } = await sb.from('cost_master').upsert(payload.slice(i, i + 500), { onConflict: 'item_id' });
    if (error) { console.error('✗ cost_master: ' + error.message); bad++; }
  }
  const { count } = await sb.from('cost_master').select('*', { count: 'exact', head: true });
  console.log(`cost_master: ${count} rows in Supabase (imported ${ids.length})`);
  if (count < ids.length) bad++;
}
if (Object.keys(slmap).length) console.log(`slmap: ${Object.keys(slmap).length} campaign mappings found in the export; they are rebuilt from each month's saved SL campaigns (nothing to import).`);

console.table(report);
console.log(bad ? `\n${bad} problem(s). Fix them and re-run (the script is safe to repeat).` : '\nAll months match the artifact.');
process.exit(bad ? 1 : 0);

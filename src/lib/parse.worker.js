/* Parses the Blinkit payout zip / xlsx files off the main thread. Posts step updates, then the aggregate. */
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { pnlCore } from './pnlCore.js';

const core = pnlCore();
const OPTS = { type: 'array', dense: true, cellHTML: false, cellText: false, cellNF: false, cellStyles: false, cellDates: false };

function sheetRows(wb, name) {
  const ws = wb.Sheets[name];
  if (!ws) return null;
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });
}
function step(id, state, text) { postMessage({ type: 'step', id, state, text }); }

onmessage = async (e) => {
  try {
    const files = e.data.files;
    const named = [];
    let srcName = '';
    for (const f of files) {
      if (/\.zip$/i.test(f.name)) {
        srcName = f.name;
        step('zip', 'run', 'Opening ' + f.name);
        let zip;
        try { zip = await JSZip.loadAsync(f); }
        catch (err) { throw new Error('"' + f.name + '" is not a readable zip file (' + (err && err.message || err) + ').'); }
        for (const p of Object.keys(zip.files)) {
          const z = zip.files[p];
          if (z.dir || !/\.xlsx$/i.test(p)) continue;
          if (!srcName || /^payout/i.test(p)) srcName = srcName || p;
          named.push({ name: p, get: () => z.async('arraybuffer') });
          if (/payout_sheet/i.test(p)) srcName = p;
        }
        step('zip', 'ok', 'Opened ' + f.name + ' (' + named.length + ' sheets inside)');
      } else {
        named.push({ name: f.name, get: () => f.arrayBuffer() });
        if (!srcName) srcName = f.name;
      }
    }
    const pick = (re) => named.find((n) => re.test(n.name.split('/').pop()));
    const ab = pick(/order_level/i), inv = pick(/inventory_charges/i), pb = pick(/^payout breakup/i);
    if (!ab) throw new Error('A&B. Order_level_charges.xlsx was not found. Upload the payout zip or that file.');
    const sheets = {};
    step('orders', 'run', 'Reading orders and returns (largest file, can take a minute)');
    let wb = XLSX.read(await ab.get(), Object.assign({ sheets: ['Forward & Return Orders', 'Return Charge', 'Payout Breakup'] }, OPTS));
    sheets.orders = sheetRows(wb, 'Forward & Return Orders');
    sheets.returnCharge = sheetRows(wb, 'Return Charge');
    sheets.breakup = sheetRows(wb, 'Payout Breakup');
    wb = null;
    if (!sheets.orders) throw new Error('The sheet "Forward & Return Orders" is missing from A&B. Order_level_charges.xlsx.');
    step('orders', 'ok', 'Orders read: ' + sheets.orders.length.toLocaleString('en-IN') + ' rows');
    if (inv) {
      step('inv', 'run', 'Reading storage charges and stock');
      wb = XLSX.read(await inv.get(), Object.assign({ sheets: ['Aging Charge', 'Upfront Charge', 'Recall Charge'] }, OPTS));
      sheets.aging = sheetRows(wb, 'Aging Charge');
      sheets.upfront = sheetRows(wb, 'Upfront Charge');
      sheets.recall = sheetRows(wb, 'Recall Charge');
      wb = null;
      step('inv', 'ok', 'Storage read: ' + (sheets.aging ? sheets.aging.length : 0).toLocaleString('en-IN') + ' ageing rows');
    } else step('inv', 'warn', 'C. Inventory_charges.xlsx not found; storage and stock will be missing');
    if (pb && !sheets.breakup) {
      wb = XLSX.read(await pb.get(), Object.assign({ sheets: ['Payout Breakup'] }, OPTS));
      sheets.breakup = sheetRows(wb, 'Payout Breakup');
      wb = null;
    }
    step('calc', 'run', 'Adding up each SKU');
    const agg = core.aggregate(sheets, srcName);
    step('calc', 'ok', 'Found ' + Object.keys(agg.items).length + ' items for ' + (agg.month || 'unknown month'));
    postMessage({ type: 'done', agg, srcName });
  } catch (err) {
    postMessage({ type: 'error', message: String((err && err.message) || err) });
  }
};

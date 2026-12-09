import { describe, it, expect } from 'vitest';
import { pnlCore } from '../src/lib/pnlCore.js';
import { modelToPayload, tablesToModel } from '../src/lib/mapping.js';

const core = pnlCore();

/* A small sample month (November 2026) with every number worked out by hand.
   Item 1001: 15 sold, 2 returned. Item 1002: 4 sold, no cost on file. Item 1003: storage only. */
const sheets = {
  orders: [
    ['Order Type', 'Item ID', 'Quantity', 'Item Level Payout', 'Total Gross Bill Amount', 'Product Name', 'Forward Invoice Date', 'Total Tax', 'Commission GST (Rs)', 'Shipping GST (Rs)'],
    ['Forward', '1001', 10, 1000, 1180, 'Kadhai 20cm', '2026-11-05', 180, 18, 0],
    ['Forward', '1001', 5, 500, 590, 'Kadhai 20cm', '2026-11-12', 90, 9, 0],
    ['Return', '1001', 2, -200, -236, 'Kadhai 20cm', '2026-11-14', 36, 0, 0],
    ['Forward', '1002', 4, 400, 472, 'Sauce pan', '2026-11-20', 72, 0, 0],
  ],
  returnCharge: [
    ['Item ID', 'Total Amount (Incl. GST)', 'Total Taxable Amount'],
    ['1001', 118, 100],
  ],
  aging: [
    ['Item ID', 'Date', 'Sellable Inventory (in Units)', 'Aging Amount (Rs)', 'Reversed Amount (Rs)', 'Total Aging Amt CN-ed (Rs)'],
    ['1001', '2026-11-29', 30, 50, 10, 5],
    ['1001', '2026-11-30', 20, 20, 0, 0],
    ['1002', '2026-11-30', 8, 0, 0, 0],
    ['1003', '2026-11-30', 7, 12, 0, 0],
  ],
  upfront: [['Item ID', 'Qty', 'Total Charge (Rs)'], ['1001', 100, 500]],
  recall: [['Item ID', 'Total Charge (Rs)']],
  breakup: [
    ['S. No.', 'Particular', 'Sale/Amount Charged', 'Return/Reversal', 'Net Amount'],
    ['', 'Sales', null, null, ''],
    ['A', 'Customer Payable (Rs)', 3000, 500, 2500],
    ['B', 'Commission (Rs)', null, null, -300],
    ['', 'Net Payout in this Cycle (Rs)', null, null, 2000],
  ],
};

describe('aggregate (sample month)', () => {
  const agg = core.aggregate(sheets, 'payout_sheet_2026-11-01_To_2026-11-30.zip');

  it('reads the month from the file name', () => expect(agg.month).toBe('2026-11'));
  it('keeps everything ex GST', () => {
    expect(agg.basis).toBe('exgst');
    expect(agg.warnings).toEqual([]);
    expect(agg.outTax).toBe(306);   // 180 + 90 - 36 + 72
    expect(agg.feeGst).toBe(27);    // 18 + 9
    expect(agg.gstAdj).toBeCloseTo(306 - 27 - -18, 2); // outTax - feeGst - rcGst, rcGst = 100 - 118
  });
  it('item 1001 totals', () => {
    const x = agg.items['1001'];
    expect(x.so).toBe(15);
    expect(x.re).toBe(2);
    expect(x.inf).toBeCloseTo(838 + 419, 2);
    expect(x.ref).toBeCloseTo(-164, 2);
    expect(x.rc).toBeCloseTo(100, 2);
    expect(x.g).toBeCloseTo(1500, 2);
    expect(x.rg).toBeCloseTo(200, 2);
    expect(x.ag).toBeCloseTo(35 + 20, 2);
    expect(x.st).toBe(20); // stock counts only on the last ageing date
  });
  it('reads the payout breakup', () => {
    expect(agg.netPayout).toBe(2000);
    expect(agg.customerPayableGross).toBe(3000);
    expect(agg.returnsGross).toBe(500);
    expect(agg.breakup.map((b) => b.label)).toEqual(['Customer Payable', 'Commission']);
    expect(agg.lastStockDate).toBe('2026-11-30');
  });
  it('throws a readable error when the orders sheet is wrong', () => {
    expect(() => core.aggregate({ orders: [['nope']] }, 'x')).toThrow(/Forward & Return Orders/);
  });
  it('warns and falls back to incl-GST when GST columns are missing', () => {
    const a = core.aggregate({ orders: [['Order Type', 'Item ID', 'Item Level Payout', 'Quantity', 'Total Gross Bill Amount'], ['Forward', '9', 100, 1, 118]] }, 'payout_sheet_2026-11-01_To_2026-11-30.zip');
    expect(a.basis).toBe('');
    expect(a.warnings[0]).toMatch(/no GST columns/);
    expect(a.items['9'].inf).toBe(100);
  });

  const costs = { 1001: { sku: 'KAD1', pid: 'P1', name: 'Kadhai', cs: 100 } };
  const { rows, storageOnly } = core.buildRows(agg, costs, null);

  it('buildRows: sold items become rows, storage-only items are listed separately', () => {
    expect(rows.map((r) => r.i)).toEqual(['1001', '1002']); // sorted by inflow
    expect(storageOnly).toEqual([{ i: '1003', s: '', n: '', ag: 12, st: 7 }]);
    const r = rows[0];
    expect(r.s).toBe('KAD1');
    expect(r.asp).toBe(100);   // (1500 - 200) / 13
    expect(r.pr).toBe(118);    // (1770 - 236) / 13
    expect(r.ref).toBeCloseTo(-64, 2); // -164 refund + 100 return charge
    expect(rows[1].cs).toBeNull();
  });

  it('calcRow: hand-calculated P&L for item 1001', () => {
    const c = core.calcRow(rows[0], 0);
    expect(c.net).toBe(13);
    expect(c.NET).toBeCloseTo(1193, 2);
    expect(c.up).toBe(75);              // Rs 5 on all 15 shipped units
    expect(c.cogs).toBe(1500);          // landed cost on every unit shipped
    expect(c.storu).toBeCloseTo(10, 6); // (75 + 55) / 13
    expect(c.total).toBeCloseTo(1193 - 1500 - 75 - 55, 6); // -437
    expect(c.margin).toBeCloseTo(1193 / 13 - 1500 / 13 - 10, 6);
    expect(c.cover).toBeCloseTo(20 / 13, 6);
    expect(c.label).toBe('1.5x Overstock');
  });

  it('totals add up across SKUs', () => {
    const t = core.totals(rows, 0, null, 0, 0);
    expect(t.so).toBe(19);
    expect(t.re).toBe(2);
    expect(t.net).toBe(17);
    expect(t.skus).toBe(2);
    expect(t.up).toBe(95);
  });

  it('flags the SKU with no landed cost', () => {
    const acts = core.actions(rows, 0, [], 0);
    expect(acts.some((a) => a.i === '1002' && a.area === 'Data')).toBe(true);
  });
});

describe('regression: real saved month rows (September 2026, top SKU)', () => {
  // Row copied from the artifact's saved "2026-09" document.
  const row = { i: '10211539', s: '20GSAUCEPAN10', p: '643062', n: '', so: 3759, re: 128, inf: 1132634.44, ref: -41264.36, cs: 188.47, ag: 116294.61, g: 0, rg: 0, asp: 379, st: null, stl: '0.7x Understock' };
  it('matches the hand-calculated figures', () => {
    const c = core.calcRow(row, 0);
    expect(c.net).toBe(3631);
    expect(c.NET).toBeCloseTo(1091370.08, 2);
    expect(c.cogs).toBeCloseTo(708458.73, 2);
    expect(c.up).toBe(18795);
    expect(c.total).toBeCloseTo(247821.74, 2);
    expect(c.label).toBe('0.7x Understock'); // legacy label is kept when there is no stock figure
  });
});

describe('SL banner and display allocation', () => {
  const rows = [
    { i: '1', s: 'A', so: 10, re: 0, inf: 800, ref: 0, cs: 50, ag: 0, g: 1000, rg: 0, asp: 100, as: 0 },
    { i: '2', s: 'B', so: 10, re: 0, inf: 800, ref: 0, cs: 50, ag: 0, g: 3000, rg: 0, asp: 300, as: 0 },
  ];
  it('splits a campaign by sales and display by sales share', () => {
    const a = core.slAllocate(rows, { banner: [{ id: 'c1', name: 'SL A B', spend: 400, skus: ['A', 'b'] }, { id: 'c2', name: 'SL none', spend: 50, skus: ['ZZ'] }], display: 400 });
    expect(a.slTotal).toBe(450);
    expect(a.unalloc).toBe(50);
    const byI = Object.fromEntries(a.rows.map((r) => [r.i, r]));
    expect(byI['1'].xs).toBeCloseTo(100, 6); // 400 * 1000/4000
    expect(byI['2'].xs).toBeCloseTo(300, 6);
    expect(byI['1'].xd).toBeCloseTo(100, 6); // 400 * 1000/4000
    expect(byI['2'].xd).toBeCloseTo(300, 6);
  });
});

describe('DB mapping round trip', () => {
  it('model -> save_month payload -> tables -> model keeps every number', () => {
    const model = {
      month: '2026-11', source: 'x.zip', basis: 'exgst', netPayout: 2000, customerPayableGross: 3000, returnsGross: 500, gstAdj: 345, outTax: 306, feeGst: 27, lastStockDate: '2026-11-30',
      breakup: [{ code: 'A', label: 'Customer Payable', amount: 2500 }], warnings: [], adsTotal: 900, assocTotal: 600, adsSource: 'sheet',
      rows: [{ i: '1', s: 'A', p: 'P1', n: 'Kadhai', so: 10, re: 1, inf: 800, ref: -20, cs: 50, ag: 5, g: 1000, rg: 100, asp: 100, pr: 118, as: 300, st: 4 },
        { i: '2', s: 'B', p: '', n: 'Pan', so: 3, re: 0, inf: 300, ref: 0, cs: null, ag: 0, g: 400, rg: 0, asp: 133, pr: null, as: null, st: null, stl: '1.0x Balanced' }],
      storageOnly: [{ i: '3', s: '', n: 'Old', ag: 12, st: 7 }],
      sl: { source: 'r.xls', from: '2026-11-01', to: '2026-11-30', pl: 400, rec: 100, display: 50, banner: [{ id: 'c1', name: 'SL A', spend: 400, skus: ['A'], how: 'name' }] },
    };
    const p = modelToPayload(model);
    expect(p.p_month.display_spend).toBe(50);
    // simulate what Postgres returns for the tables
    const mo = { ...p.p_month, id: 'uuid-1', updated_at: '2026-12-09T00:00:00Z' };
    const rows = p.p_rows.map((r) => ({ ...r }));
    const back = tablesToModel(mo, rows, p.p_storage, p.p_campaigns);
    expect(back.rows).toEqual(model.rows);
    expect(back.storageOnly).toEqual(model.storageOnly);
    expect(back.netPayout).toBe(2000);
    expect(back.adsTotal).toBe(900);
    expect(back.assocTotal).toBe(600);
    expect(back.sl.display).toBe(50);
    expect(back.sl.banner).toEqual(model.sl.banner);
    expect(back.sl.pl).toBe(400);
  });
});

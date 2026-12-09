/* PNL core: pure functions shared by the page and its parsing worker.
   Copied verbatim from the Claude artifact "Blinkit Monthly P&L". Do not edit the logic here
   without re-running tests/pnlCore.test.js. */
export function pnlCore() {
  const num = (v) => {
    if (v == null) return 0;
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    const s = String(v).replace(/[,'\s₹]/g, '').replace(/^INR/i, '');
    if (s === '' || s === '-') return 0;
    const n = parseFloat(s);
    return isFinite(n) ? n : 0;
  };
  const txt = (v) => (v == null ? '' : String(v).trim());
  const idStr = (v) => txt(v).replace(/\.0+$/, '');

  function findHeader(rows, must) {
    for (let i = 0; i < Math.min(rows.length, 20); i++) {
      const r = rows[i] || [];
      const cells = r.map(txt);
      if (must.every((m) => cells.includes(m))) return i;
    }
    return -1;
  }
  function cols(header, names) {
    const cells = header.map(txt), out = {};
    for (const n of names) out[n] = cells.indexOf(n);
    return out;
  }

  /* sheets: { orders, returnCharge, aging, upfront, recall, breakup } -> arrays of rows (arrays) */
  function aggregate(sheets, fileName) {
    const warnings = [];
    const items = {};
    const it = (id) => items[id] || (items[id] = { so: 0, re: 0, inf: 0, ref: 0, rc: 0, g: 0, rg: 0, gi: 0, rgi: 0, ag: 0, up: 0, upq: 0, rcl: 0, st: 0, n: '' });
    let outTax = 0, feeGst = 0, rcGst = 0, exgst = true;
    const monthVotes = {};

    // A&B: Forward & Return Orders
    const O = sheets.orders || [];
    const ho = findHeader(O, ['Order Type', 'Item ID', 'Item Level Payout']);
    if (ho < 0) throw new Error('Could not find the "Forward & Return Orders" sheet in A&B. Order_level_charges.xlsx.');
    const c = cols(O[ho], ['Order Type', 'Item ID', 'Quantity', 'Item Level Payout', 'Total Gross Bill Amount', 'Product Name', 'Forward Invoice Date', 'Total Tax', 'Commission GST (Rs)', 'Shipping GST (Rs)']);
    if (c['Total Tax'] < 0 || c['Commission GST (Rs)'] < 0 || c['Shipping GST (Rs)'] < 0) { exgst = false; warnings.push('The orders sheet has no GST columns, so this month is shown including GST.'); }
    let fwdRows = 0, retRows = 0;
    for (let i = ho + 1; i < O.length; i++) {
      const r = O[i]; if (!r) continue;
      const type = txt(r[c['Order Type']]).toLowerCase();
      const id = idStr(r[c['Item ID']]);
      if (!id || (type !== 'forward' && type !== 'return')) continue;
      const x = it(id);
      const q = Math.abs(num(r[c['Quantity']]));
      const sgn = type === 'forward' ? 1 : -1;
      const tax = exgst ? Math.abs(num(r[c['Total Tax']])) : 0;
      const fg = exgst ? num(r[c['Commission GST (Rs)']]) + num(r[c['Shipping GST (Rs)']]) : 0;
      // Everything is kept net of GST: take the output GST on the sale out of the payout, and put back the GST on Blinkit's fees (input credit).
      const pay = num(r[c['Item Level Payout']]) - sgn * tax + fg;
      const gIncl = num(r[c['Total Gross Bill Amount']]);
      const g = gIncl - sgn * tax;
      outTax += sgn * tax; feeGst += fg;
      if (type === 'forward') x.gi += gIncl; else x.rgi += Math.abs(gIncl);
      if (!x.n && c['Product Name'] >= 0) x.n = txt(r[c['Product Name']]);
      if (type === 'forward') {
        fwdRows++; x.so += q; x.inf += pay; x.g += g;
        const d = txt(r[c['Forward Invoice Date']]).slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(d)) monthVotes[d] = (monthVotes[d] || 0) + 1;
      } else { retRows++; x.re += q; x.ref += pay; x.rg += Math.abs(g); }
    }

    // A&B: Return Charge (customer return charges per item, incl. GST)
    const RC = sheets.returnCharge || [];
    const hr = findHeader(RC, ['Item ID', 'Total Amount (Incl. GST)']);
    let rcTotal = 0;
    if (hr >= 0) {
      const cr = cols(RC[hr], ['Item ID', 'Total Amount (Incl. GST)', 'Total Taxable Amount']);
      const rcCol = exgst && cr['Total Taxable Amount'] >= 0 ? 'Total Taxable Amount' : 'Total Amount (Incl. GST)';
      for (let i = hr + 1; i < RC.length; i++) {
        const r = RC[i]; if (!r) continue;
        const id = idStr(r[cr['Item ID']]); if (!id) continue;
        const v = num(r[cr[rcCol]]);
        it(id).rc += v; rcTotal += v;
        if (rcCol === 'Total Taxable Amount') rcGst += v - num(r[cr['Total Amount (Incl. GST)']]);
      }
    } else warnings.push('No "Return Charge" sheet found; customer return charges are not in refunds.');

    // C: Aging Charge (net after reversal and credit notes, incl. GST) + month-end stock
    const AG = sheets.aging || [];
    const ha = findHeader(AG, ['Item ID', 'Date', 'Sellable Inventory (in Units)']);
    let lastDate = '';
    if (ha >= 0) {
      const ca = cols(AG[ha], ['Item ID', 'Date', 'Sellable Inventory (in Units)', 'Net amount after reversal and credit notes (Rs)', 'Net Amount after reversal (Rs)', 'Total Amount (Rs)', 'Aging Amount (Rs)', 'Reversed Amount (Rs)', 'Total Aging Amt CN-ed (Rs)']);
      const agEx = exgst && ca['Aging Amount (Rs)'] >= 0;
      const amtCol = ca['Net amount after reversal and credit notes (Rs)'] >= 0 ? ca['Net amount after reversal and credit notes (Rs)']
        : ca['Net Amount after reversal (Rs)'] >= 0 ? ca['Net Amount after reversal (Rs)'] : ca['Total Amount (Rs)'];
      for (let i = ha + 1; i < AG.length; i++) {
        const r = AG[i]; if (!r) continue;
        const d = txt(r[ca['Date']]); if (d > lastDate) lastDate = d;
      }
      for (let i = ha + 1; i < AG.length; i++) {
        const r = AG[i]; if (!r) continue;
        const id = idStr(r[ca['Item ID']]); if (!id) continue;
        const x = it(id);
        // ex GST: ageing amount less reversals and credit notes, before GST
        x.ag += agEx ? num(r[ca['Aging Amount (Rs)']]) - (ca['Reversed Amount (Rs)'] >= 0 ? num(r[ca['Reversed Amount (Rs)']]) : 0) - (ca['Total Aging Amt CN-ed (Rs)'] >= 0 ? num(r[ca['Total Aging Amt CN-ed (Rs)']]) : 0) : num(r[amtCol]);
        if (txt(r[ca['Date']]) === lastDate) x.st += num(r[ca['Sellable Inventory (in Units)']]);
      }
    } else warnings.push('No "Aging Charge" sheet found; ageing storage and stock cover are missing.');

    // C: Upfront Charge (GRN) and Recall, for reference
    const UP = sheets.upfront || [];
    const hu = findHeader(UP, ['Item ID', 'Qty', 'Total Charge (Rs)']);
    if (hu >= 0) {
      const cu = cols(UP[hu], ['Item ID', 'Qty', 'Total Charge (Rs)']);
      for (let i = hu + 1; i < UP.length; i++) {
        const r = UP[i]; if (!r) continue;
        const id = idStr(r[cu['Item ID']]); if (!id) continue;
        it(id).up += num(r[cu['Total Charge (Rs)']]); it(id).upq += num(r[cu['Qty']]);
      }
    }
    const RL = sheets.recall || [];
    const hl = findHeader(RL, ['Item ID', 'Total Charge (Rs)']);
    if (hl >= 0) {
      const cl = cols(RL[hl], ['Item ID', 'Total Charge (Rs)']);
      for (let i = hl + 1; i < RL.length; i++) {
        const r = RL[i]; if (!r) continue;
        const id = idStr(r[cl['Item ID']]); if (!id) continue;
        it(id).rcl += num(r[cl['Total Charge (Rs)']]);
      }
    }

    // Payout Breakup
    const B = sheets.breakup || [];
    const hb = findHeader(B, ['Particular', 'Net Amount']);
    const breakup = []; let netPayout = null, customerPayableGross = null, returnsGross = null;
    if (hb >= 0) {
      const cb = cols(B[hb], ['S. No.', 'Particular', 'Sale/Amount Charged', 'Return/Reversal', 'Net Amount']);
      for (let i = hb + 1; i < B.length; i++) {
        const r = B[i]; if (!r) continue;
        const label = txt(r[cb['Particular']]).replace(/\s*\(Rs\)\s*$/i, '');
        if (!label) continue;
        const raw = txt(r[cb['Net Amount']]);
        const amount = num(raw);
        if (/^Net Payout in this Cycle/i.test(label)) { netPayout = amount; continue; }
        if (/^(Amount calculated|Unsettled from)/i.test(label)) continue;
        if (/^Customer Payable/i.test(label)) { customerPayableGross = num(r[cb['Sale/Amount Charged']]); returnsGross = num(r[cb['Return/Reversal']]); }
        if (raw === '' && !txt(r[cb['S. No.']])) continue; // section heading
        if (amount === 0) continue;
        breakup.push({ code: txt(r[cb['S. No.']]), label, amount: Math.round(amount * 100) / 100 });
      }
    } else warnings.push('No Payout Breakup found; reconciliation is skipped.');

    // Month
    let month = '';
    const m = /(\d{4})-(\d{2})-\d{2}\s*_?\s*To/i.exec(fileName || '');
    if (m) month = m[1] + '-' + m[2];
    if (!month) {
      let best = 0;
      for (const k in monthVotes) if (monthVotes[k] > best) { best = monthVotes[k]; month = k; }
    }
    // Round item numbers
    for (const id in items) {
      const x = items[id];
      for (const k of ['inf', 'ref', 'rc', 'g', 'rg', 'gi', 'rgi', 'ag', 'up']) x[k] = Math.round(x[k] * 100) / 100;
    }
    const gstAdj = exgst ? Math.round((outTax - feeGst - rcGst) * 100) / 100 : 0;
    return { items, month, breakup, netPayout, customerPayableGross, returnsGross, rcTotal, lastStockDate: lastDate, fwdRows, retRows, warnings, basis: exgst ? 'exgst' : '', gstAdj, outTax: Math.round(outTax), feeGst: Math.round(feeGst) };
  }

  /* Build saved rows for a month from aggregate + cost master + ads */
  function buildRows(agg, costs, ads) {
    const rows = [];
    for (const id in agg.items) {
      const x = agg.items[id];
      if (x.so === 0 && x.re === 0) continue; // storage-only item, listed separately
      const cm = costs[id] || {};
      const net = x.so - x.re;
      const asp = net > 0 ? (x.g - x.rg) / net : (x.so > 0 ? x.g / x.so : 0);
      const pr = net > 0 ? (x.gi - x.rgi) / net : (x.so > 0 ? x.gi / x.so : 0);
      const pid = cm.pid || '';
      const assoc = ads && ads.byPid && pid ? (ads.byPid[pid] || 0) : 0;
      rows.push({
        i: id, s: cm.sku || '', p: pid, n: x.n || cm.name || '',
        so: x.so, re: x.re, inf: x.inf, ref: Math.round((x.ref + x.rc) * 100) / 100,
        cs: cm.cs == null ? null : cm.cs, ag: x.ag, g: x.g, rg: x.rg,
        asp: Math.round(asp * 100) / 100, pr: Math.round(pr * 100) / 100, as: assoc, st: x.st,
      });
    }
    const storageOnly = [];
    for (const id in agg.items) {
      const x = agg.items[id];
      if (x.so === 0 && x.re === 0 && x.ag > 0) storageOnly.push({ i: id, s: (costs[id] || {}).sku || '', n: x.n || (costs[id] || {}).name || '', ag: x.ag, st: x.st });
    }
    rows.sort((a, b) => b.inf - a.inf);
    storageOnly.sort((a, b) => b.ag - a.ag);
    return { rows, storageOnly };
  }

  /* Per-row P&L, same formulas as the SKU P&L sheet */
  function calcRow(r, factor) {
    const net = r.so - r.re;
    const NET = r.inf + r.ref;
    const d = (a, b) => (b ? a / b : 0);
    // House rules: upfront storage is ₹5 on every unit shipped (returns included), not Blinkit's GRN bill;
    // landed cost is charged on every unit shipped, and returned units get no cost back.
    const up = Math.max(r.so, 0) * 5;
    const cs = r.cs == null ? 0 : r.cs;
    const cogs = cs * r.so;
    const csu = d(cogs, net);
    const netu = d(NET, net);
    const storu = d(up + r.ag, net);
    const margin = netu - (csu + storu);
    const total = NET - cogs - up - r.ag;
    const adBase = r.ad != null ? r.ad : (r.as != null ? r.as * (factor || 0) : null);
    const xs = r.xs || 0, xd = r.xd || 0;
    const ad = adBase == null && !(xs + xd) ? null : (adBase || 0) + xs + xd;
    const adsu = ad == null ? null : d(ad, net);
    const after = adsu == null ? null : margin - adsu;
    const cover = r.st == null ? null : d(r.st, net);
    let label = r.stl || '';
    if (cover != null && net > 0) {
      const rc = Math.round(cover * 10) / 10;
      label = rc.toFixed(1) + 'x ' + (rc > 1 ? 'Overstock' : rc < 1 ? 'Understock' : 'Balanced');
    }
    return {
      net, retp: d(r.re, net), NET, netu, cs, noads: d(netu - csu, r.asp), up, storu, tcs: csu + storu, cogs, csu,
      margin, total, pct: d(margin, r.asp), ad, adsu, tacos: ad == null ? null : d(ad, r.inf),
      after, totalAfter: ad == null ? null : total - ad, afterPct: after == null ? null : d(after, r.asp),
      cover, label, exstor: margin + storu, cash: netu - csu, missingCost: r.cs == null,
      adBase, xs, xd, tacosBase: adBase == null ? null : d(adBase, r.inf),
    };
  }

  function totals(rows, factor, adsTotal, unalloc, disp) {
    const t = { so: 0, re: 0, net: 0, inf: 0, ref: 0, NET: 0, gross: 0, up: 0, ag: 0, cogs: 0, before: 0, ad: 0, after: 0, skus: 0, loss: 0, lossAmt: 0 };
    let adKnown = false;
    for (const r of rows) {
      const c = calcRow(r, factor);
      t.so += r.so; t.re += r.re; t.net += c.net; t.inf += r.inf; t.ref += r.ref; t.NET += c.NET;
      t.gross += c.net * r.asp; t.up += c.up; t.ag += r.ag; t.cogs += c.cogs; t.before += c.total;
      if (c.ad != null) { t.ad += c.ad; adKnown = true; }
      if (c.totalAfter != null) { t.after += c.totalAfter; if (c.totalAfter < 0) { t.loss++; t.lossAmt += c.totalAfter; } }
      t.skus++;
    }
    if (!adKnown && adsTotal) { t.ad = adsTotal + (disp || 0); t.after = t.before - t.ad; t.adEstimated = 'total-only'; }
    else if (unalloc) { t.ad += unalloc; t.after -= unalloc; }
    t.unalloc = unalloc || 0;
    t.adKnown = adKnown;
    t.storage = t.up + t.ag;
    t.beforePct = t.gross ? t.before / t.gross : 0;
    t.afterPct = t.gross ? t.after / t.gross : 0;
    t.tacos = t.inf ? t.ad / t.inf : 0;
    t.retp = t.net ? t.re / t.net : 0;
    t.storu = t.net ? t.storage / t.net : 0;
    return t;
  }

  /* Recommended actions — rules from the saved P&L guardrails */
  function actions(rows, factor, prevRows, prevFactor) {
    const prev = {};
    for (const p of prevRows || []) prev[p.i] = p;
    const out = [];
    const fmt = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
    const pct = (n) => (n * 100).toFixed(0) + '%';
    const ending9 = (v) => Math.max(9, Math.round(v / 10) * 10 - 1);
    for (const r of rows) {
      const c = calcRow(r, factor);
      if (c.net <= 0) continue;
      const sku = r.s || r.i;
      const base = { i: r.i, s: sku, n: r.n, net: c.net, asp: r.asp, pct: c.pct, afterPct: c.afterPct, tacos: c.tacos, ad: c.ad, totalAfter: c.totalAfter, label: c.label };
      const p = prev[r.i];
      const pnet = p ? p.so - p.re : null;
      const uchg = p && pnet > 0 ? c.net / pnet - 1 : null;
      const PR = r.pr || r.asp, PPR = p ? (p.pr || p.asp) : 0; // customer price incl GST, for price moves
      const aspchg = p && PPR ? PR / PPR - 1 : null;
      base.uchg = uchg; base.aspchg = aspchg;
      const cover = c.cover;
      const over = cover != null && cover >= 2.5;
      const push = (area, kind, action, why, extra) => out.push(Object.assign({}, base, { area, kind, action, why }, extra || {}));

      if (c.missingCost) { push('Data', 'fix', 'Add landed cost (CS) in the Cost master', 'No cost on file, so margin is overstated'); continue; }

      // ---- Ads
      if (c.ad != null && c.ad > 0) {
        if (c.net < 20) {
          push('Ads', 'review', 'Review: ' + fmt(c.ad) + ' spent on ' + c.net + ' units', 'Too few units to judge; check the campaign is worth running');
        } else if (/COLANDER|CHOPSTICK/i.test(sku)) {
          push('Ads', 'hold', 'Hold spend; no raises', 'Already ranks top with low competition');
        } else if (c.adsu > c.exstor) {
          const target = Math.max(0, over ? c.exstor - 0.10 * r.asp : c.margin - 0.08 * r.asp);
          const cut = c.adsu ? 1 - target / c.adsu : 1;
          push('Ads', 'cut-hard', cut >= 0.95 ? 'Pause ads' : 'Cut ad spend ~' + pct(Math.min(cut, 0.95)), 'Ads ' + fmt(c.adsu) + '/unit exceed the ' + fmt(c.exstor) + '/unit it earns before storage', { save: c.ad - target * c.net });
        } else if (c.afterPct < 0.08 && c.adsu > 0.4 * Math.max(c.margin, 1)) {
          if (over) push('Ads', 'hold', 'Hold for clearance; no bid raises', 'Overstocked (' + c.label + '); ads still cost less than it earns before storage');
          else {
            const target = Math.max(0, c.margin - 0.08 * r.asp);
            const cut = c.adsu ? 1 - target / c.adsu : 1;
            push('Ads', 'cut', cut >= 0.95 ? 'Stop ads' : 'Cut ad spend ~' + pct(cut), 'TACOS ' + pct(c.tacos) + ', margin after ads ' + pct(c.afterPct), { save: c.ad - target * c.net });
          }
        } else if (c.afterPct >= 0.18 && c.adsu <= 0.35 * c.margin && (cover == null || cover >= 0.8) && c.tacos < 0.07) {
          let raise = c.tacos < 0.05 ? 15 : 10;
          if (/SAUCEPAN|SAUCE/i.test(sku + ' ' + r.n)) raise = 10;
          push('Ads', 'scale', 'Raise bids +' + raise + '% on best keywords', 'TACOS ' + (c.tacos * 100).toFixed(1) + '%, margin after ads ' + pct(c.afterPct));
        } else if (c.afterPct >= 0.15 && c.tacos >= 0.09) {
          push('Ads', 'hold', 'Hold bids', 'Profitable, but TACOS already ' + pct(c.tacos));
        }
      }

      // ---- Price
      if (c.margin < 0 && c.exstor < 0.05 * r.asp) {
        push('Price', 'fix', 'Fix price or cost', 'Loses money even before storage (' + fmt(c.exstor) + '/unit)');
      } else if (cover != null && cover < 0.8 && uchg != null && uchg > 0.10 && c.afterPct != null && c.afterPct < 0.30 && c.margin > 0) {
        push('Price', 'raise', 'Raise ' + fmt(PR) + ' → ' + fmt(ending9(PR * 1.03)) + ' (+3%)', 'Demand ' + (uchg >= 0 ? '+' : '') + pct(uchg) + ' with only ' + c.label + ' stock cover');
      } else if (aspchg != null && aspchg < -0.04 && c.afterPct != null && c.afterPct >= 0.15) {
        const to = Math.min(PPR, PR * 1.05);
        push('Price', 'raise', 'Restore ' + fmt(PR) + ' → ' + fmt(ending9(to)) + ' (max +5%)', 'Price fell ' + pct(-aspchg) + ' vs last month; units ' + (uchg == null ? 'n/a' : (uchg >= 0 ? '+' : '') + pct(uchg)));
      } else if (over && r.ag >= 25000 && c.cash / r.asp >= 0.25 && (c.afterPct == null || c.afterPct < 0.10)) {
        const ratio = c.netu / r.asp;
        const lose = 0.10 * r.asp * ratio;
        const be = c.cash > lose ? c.cash / (c.cash - lose) - 1 : null;
        push('Price', 'test', 'Test −10% (' + fmt(PR) + ' → ' + fmt(ending9(PR * 0.9)) + ') for 14 days', 'Ageing ' + fmt(r.ag) + '/month, ' + c.label + '. Keep only if units/day rise more than ' + (be == null ? 'n/a' : pct(be)), { beLift: be });
      }
    }
    return out;
  }

  /* SL banner spend -> the SKUs of each SL campaign, by each SKU's sales (gross at selling price).
     Display spend -> every SKU, by its share of total sales. */
  function slAllocate(rows, sl) {
    const out = { rows: rows || [], camps: [], unalloc: 0, slTotal: 0, display: 0, sales: 0 };
    if (!sl) return out;
    const bySku = {};
    for (const r of out.rows) if (r.s) bySku[String(r.s).toUpperCase()] = r;
    const xs = {}, xd = {};
    for (const c of sl.banner || []) {
      const skus = (c.skus || []).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
      const hit = [...new Set(skus)].map((x) => bySku[x]).filter((r) => r && r.g > 0);
      const w = hit.reduce((a, r) => a + r.g, 0);
      const split = [];
      if (w > 0) for (const r of hit) { const v = c.spend * r.g / w; xs[r.i] = (xs[r.i] || 0) + v; split.push({ s: r.s, v, share: r.g / w }); }
      out.slTotal += c.spend;
      if (!(w > 0)) out.unalloc += c.spend;
      out.camps.push(Object.assign({}, c, { split, missing: skus.filter((x) => !bySku[x] || !(bySku[x].g > 0)), unalloc: w > 0 ? 0 : c.spend }));
    }
    const disp = +sl.display || 0;
    const G = out.rows.reduce((a, r) => a + (r.g > 0 ? r.g : 0), 0);
    out.sales = G; out.display = disp;
    if (disp > 0 && G > 0) for (const r of out.rows) if (r.g > 0) xd[r.i] = disp * r.g / G;
    out.rows = out.rows.map((r) => (xs[r.i] || xd[r.i]) ? Object.assign({}, r, { xs: xs[r.i] || 0, xd: xd[r.i] || 0 }) : r);
    return out;
  }

  return { num, aggregate, buildRows, calcRow, totals, actions, slAllocate };
}

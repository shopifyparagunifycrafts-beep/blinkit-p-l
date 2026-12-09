export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const inr = (n, d = 0) => n == null || !isFinite(n) ? '—' : (n < 0 ? '−' : '') + '₹' + Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });
export const lakh = (n) => {
  if (n == null || !isFinite(n)) return '—';
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  if (a >= 1e7) return s + '₹' + (a / 1e7).toFixed(2) + ' Cr';
  if (a >= 1e5) return s + '₹' + (a / 1e5).toFixed(1) + 'L';
  return s + '₹' + Math.round(a).toLocaleString('en-IN');
};
export const int = (n) => n == null || !isFinite(n) ? '—' : Math.round(n).toLocaleString('en-IN');
export const pc = (n, d = 1) => n == null || !isFinite(n) ? '—' : (n * 100).toFixed(d) + '%';

export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monShort = (m) => { const [y, mm] = m.split('-'); return MON[+mm - 1] + ' ' + y.slice(2); };

export function deltaChip(cur, prev, opts = {}) {
  if (prev == null || cur == null || !isFinite(prev) || !isFinite(cur)) return '';
  let txt, dir;
  if (opts.pts) { const d = (cur - prev) * 100; dir = Math.abs(d) < 0.05 ? 'flat' : (d > 0 ? 'up' : 'down'); txt = (d > 0 ? '+' : '') + d.toFixed(1) + ' pts'; }
  else { if (!prev) return ''; const d = cur / prev - 1; dir = Math.abs(d) < 0.0005 ? 'flat' : (d > 0 ? 'up' : 'down'); txt = (d > 0 ? '+' : '') + (d * 100).toFixed(1) + '%'; }
  if (opts.invert && dir !== 'flat') dir = dir === 'up' ? 'down' : 'up';
  return `<span class="delta ${dir}">${txt}</span>`;
}

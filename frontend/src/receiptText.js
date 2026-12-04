// Builds the Bluetooth printer receipt as ESC/POS text, using the printer's own
// built-in font (crisp and dark) with bold / large-text modes. The structure
// follows the on-screen receipt (ReceiptModal in App.jsx):
//
//   title, address, order no. + date, table, customer,
//   Order-Items / Price list, subtotal, discount, TOTAL, paid via, thank-you.
//
// Printers cannot print ₹ in text mode, so prices are plain numbers.

const ESC = '\x1B';
const GS = '\x1D';

// printer text must be plain ASCII
const clean = (s) =>
  String(s ?? '')
    .replace(/×/g, 'x')
    .replace(/[★⭐]/g, '*')
    .replace(/·/g, '-')
    .replace(/₹/g, '')
    .replace(/[^\x20-\x7E]/g, '?');

export const formatBillDate = (order) => {
  const d = new Date(order.completed_at || order.created_at || Date.now());
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true,
    timeZone: 'Asia/Kolkata',
  });
};

/** `width` = characters per line of the paper (32 for 58mm, 48 for 80mm). */
export function buildReceiptText(order, width = 32) {
  const W = width;
  const PRICE_W = 6;                    // fits a 5-digit amount
  const NAME_W = W - PRICE_W - 1;       // 1 space gap between name and price
  const out = [];

  const raw = (s) => out.push(s);
  const line = (s = '') => out.push(s + '\n');
  const align = (n) => raw(ESC + 'a' + String.fromCharCode(n));          // 0 left, 1 centre
  const bold = (on) => raw(ESC + 'E' + String.fromCharCode(on ? 1 : 0));
  const size = (n) => raw(GS + '!' + String.fromCharCode(n));            // 0 normal, 1 tall, 0x11 big
  const dash = () => line('-'.repeat(W));

  // word-wrap `text` to `first` characters on line 1 and `rest` on the others
  const wrap = (text, first, rest = first) => {
    const lines = [];
    let cur = '';
    const limit = () => (lines.length === 0 ? first : rest);
    String(text).split(/\s+/).filter(Boolean).forEach((word) => {
      while (word.length > limit()) {                // very long single word
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(word.slice(0, limit()));
        word = word.slice(limit());
      }
      if (!cur) cur = word;
      else if ((cur + ' ' + word).length <= limit()) cur += ' ' + word;
      else { lines.push(cur); cur = word; }
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  };

  const cols = (left, right) =>
    left.padEnd(NAME_W).slice(0, NAME_W) + ' ' + String(right).padStart(PRICE_W);
  const centerLines = (text) => wrap(clean(text), W).forEach((l) => line(l));
  const num = (n) => (parseFloat(n) || 0).toFixed(0);

  const items = order.items || [];
  const discP = parseFloat(order.discount_percentage) || 0;
  const method = order.payment?.method || 'CASH';

  raw(ESC + '@');                                   // reset printer

  // ── header ──
  align(1);
  bold(true); size(0x11);
  line('HOTEL KINARIKA');
  size(0); bold(false);
  line('Veg & Non-Veg');
  centerLines('Geet Ganga Apt., Shaniwar Peth, Pune 30');
  dash();
  bold(true);
  centerLines(order.order_number);
  bold(false);
  centerLines(formatBillDate(order));
  if (order.table_name) centerLines(order.table_name);
  if (order.customer?.phone_number) centerLines(`Customer: ${order.customer.phone_number}`);
  dash();

  // ── items ──
  align(0);
  bold(true);
  line(cols('Order-Items', 'Price'));
  bold(false);
  dash();
  items.forEach((i) => {
    const star = i.is_loyalty_eligible ? ' *' : '';
    const text = clean(`${i.quantity}x ${i.name_snapshot}${star}`);
    const price = num(parseFloat(i.price_snapshot) * i.quantity);
    wrap(text, NAME_W, NAME_W - 3).forEach((l, idx) => {
      line(idx === 0 ? cols(l, price) : '   ' + l);
    });
  });
  dash();

  // ── totals ──
  line(cols('Subtotal', num(order.original_subtotal)));
  if (discP > 0) line(cols(`Discount (${discP}%)`, '-' + num(order.discount_amount)));
  bold(true); size(0x01);                           // tall + bold, same width as normal text
  line(cols('TOTAL', num(order.final_total)));
  size(0); bold(false);

  // ── footer ──
  align(1);
  line(`Paid via ${clean(method)}`);
  dash();
  line('Thank you! Visit again.');
  raw('\n\n\n');
  return out.join('');
}

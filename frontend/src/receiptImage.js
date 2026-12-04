// Draws the receipt the same way the on-screen receipt looks (see ReceiptModal
// in App.jsx) onto a canvas, then converts it to ESC/POS raster bytes so the
// paper matches the screen: bold title, centred lines, dashed dividers,
// quantity × name on the left and the price on the right, bigger TOTAL.
//
// Keep this layout in sync with ReceiptModal if the on-screen receipt changes.

const FONT_FAMILY =
  "ui-monospace, 'SF Mono', Menlo, Consolas, 'Liberation Mono', 'Courier New', monospace";

const PAD = 8;            // left/right margin in printer dots
const BODY = 20;          // body font size (dots)
const SMALL = 18;         // small lines (address, table, paid via …)
const TITLE = 26;         // "HOTEL KINARIKA"
const BIG = 25;           // TOTAL line
const THRESHOLD = 170;    // darker than this prints as black

const money = (n) => `₹${(parseFloat(n) || 0).toFixed(0)}`;

/** Render the receipt for `order` on a canvas that is `dotsWidth` dots wide. */
export function renderReceiptCanvas(order, dotsWidth) {
  const W = dotsWidth;
  const MAX_H = 6000;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = MAX_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, MAX_H);
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  ctx.textBaseline = 'top';

  const font = (size, bold) => `${bold ? 'bold ' : ''}${size}px ${FONT_FAMILY}`;
  const lineH = (size) => Math.round(size * 1.4);
  let y = 8;

  // Break text into lines no wider than maxW (long words are split).
  const wrap = (text, maxW) => {
    const lines = [];
    let cur = '';
    const fits = (s) => ctx.measureText(s).width <= maxW;
    String(text).split(/\s+/).filter(Boolean).forEach((word) => {
      while (!fits(word) && word.length > 1) {
        let k = word.length - 1;
        while (k > 1 && !fits(word.slice(0, k))) k--;
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(word.slice(0, k));
        word = word.slice(k);
      }
      if (!cur) cur = word;
      else if (fits(cur + ' ' + word)) cur += ' ' + word;
      else { lines.push(cur); cur = word; }
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  };

  const center = (text, size, bold = false, gapAfter = 0) => {
    ctx.font = font(size, bold);
    ctx.textAlign = 'center';
    wrap(text, W - PAD * 2).forEach((l) => {
      ctx.fillText(l, W / 2, y);
      y += lineH(size);
    });
    y += gapAfter;
  };

  // left text (wrapped) + right-aligned text on the first line
  const row = (left, right, size = BODY, bold = false, gapAfter = 0) => {
    ctx.font = font(size, bold);
    const rightW = ctx.measureText(right).width;
    const lines = wrap(left, W - PAD * 2 - rightW - 12);
    lines.forEach((l, idx) => {
      ctx.textAlign = 'left';
      ctx.fillText(l, PAD, y);
      if (idx === 0) {
        ctx.textAlign = 'right';
        ctx.fillText(right, W - PAD, y);
      }
      y += lineH(size);
    });
    y += gapAfter;
  };

  const dashed = () => {
    y += 4;
    ctx.save();
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(PAD, y);
    ctx.lineTo(W - PAD, y);
    ctx.stroke();
    ctx.restore();
    y += 12;
  };

  const items = order.items || [];
  const sub = parseFloat(order.original_subtotal) || 0;
  const discP = parseFloat(order.discount_percentage) || 0;
  const discA = parseFloat(order.discount_amount) || 0;
  const total = parseFloat(order.final_total) || 0;
  const method = order.payment?.method || 'CASH';

  center('HOTEL KINARIKA', TITLE, true);
  center('Veg & Non-Veg', SMALL);
  center('Geet Ganga Apt., Shaniwar Peth, Pune 30', SMALL);
  dashed();
  center(`${order.order_number} · ${order.order_type}`, BODY, true);
  if (order.table_name) center(order.table_name, SMALL);
  if (order.customer?.phone_number) center(`Customer: ${order.customer.phone_number}`, SMALL);
  dashed();

  items.forEach((i) => {
    const star = i.is_loyalty_eligible ? ' ★' : '';
    row(`${i.quantity}× ${i.name_snapshot}${star}`, money(parseFloat(i.price_snapshot) * i.quantity), BODY, false, 3);
  });

  dashed();
  row('Subtotal', money(sub));
  if (discP > 0) row(`Discount (${discP}%)`, `-${money(discA)}`);
  y += 4;
  row('TOTAL', money(total), BIG, true);
  center(`Paid via ${method}`, SMALL, false, 2);
  dashed();
  center('Thank you! Visit again.', SMALL);
  y += 6;

  // crop to the used height
  const h = Math.min(MAX_H, Math.ceil(y));
  const out = document.createElement('canvas');
  out.width = W;
  out.height = h;
  out.getContext('2d').drawImage(canvas, 0, 0, W, h, 0, 0, W, h);
  return out;
}

/** 1-bit pixels (true = black), row-major, for tests and for the printer. */
export function canvasToBits(canvas) {
  const W = canvas.width;
  const H = canvas.height;
  const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H);
  const bits = new Uint8Array(W * H);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    bits[p] = data[i + 3] > 0 && lum < THRESHOLD ? 1 : 0;
  }
  return bits;
}

/** ESC/POS bytes: init, the picture in bands (GS v 0), then a few blank lines. */
export function canvasToEscPos(canvas) {
  const W = canvas.width;       // must be a multiple of 8
  const H = canvas.height;
  const bits = canvasToBits(canvas);
  const bytesPerRow = W / 8;
  const BAND = 128;             // rows per command; keeps small printer buffers happy

  const parts = [new Uint8Array([0x1b, 0x40])]; // ESC @  (reset)
  for (let y0 = 0; y0 < H; y0 += BAND) {
    const rows = Math.min(BAND, H - y0);
    const head = new Uint8Array([
      0x1d, 0x76, 0x30, 0x00,                       // GS v 0, normal density
      bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff,
      rows & 0xff, (rows >> 8) & 0xff,
    ]);
    const body = new Uint8Array(rows * bytesPerRow);
    for (let r = 0; r < rows; r++) {
      const rowStart = (y0 + r) * W;
      for (let b = 0; b < bytesPerRow; b++) {
        let v = 0;
        for (let bit = 0; bit < 8; bit++) {
          if (bits[rowStart + b * 8 + bit]) v |= 0x80 >> bit;
        }
        body[r * bytesPerRow + b] = v;
      }
    }
    parts.push(head, body);
  }
  parts.push(new Uint8Array([0x1b, 0x64, 0x04])); // ESC d 4  (feed 4 lines)

  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  parts.forEach((p) => { out.set(p, o); o += p.length; });
  return out;
}

/** Convenience: order -> bytes for a printer `dotsWidth` dots wide (384 = 58mm, 576 = 80mm). */
export function buildReceiptBytes(order, dotsWidth) {
  return canvasToEscPos(renderReceiptCanvas(order, dotsWidth));
}

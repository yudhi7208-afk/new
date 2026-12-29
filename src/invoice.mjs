import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import logoPage from './invoice-logo.mjs';

const navy = rgb(0.035, 0.15, 0.33), blue = rgb(0.025, 0.37, 0.81);
const muted = rgb(0.29, 0.38, 0.49), paper = rgb(1, 1, 1), tint = rgb(.945, .967, 1);
const rule = rgb(.83, .88, .94), gold = rgb(1, .75, .025);
const money = n => 'Rp' + n.toLocaleString('id-ID');
const months = 'Januari Februari Maret April Mei Juni Juli Agustus September Oktober November Desember'.split(' ');

function invoiceDate(local) {
  const [year, month, day, time] = local.split(/[- ]/);
  return Number(day) + ' ' + months[Number(month) - 1] + ' ' + year + ', ' + time.slice(0, 5) + ' WIB';
}

// Use only the stored price snapshot. A later promotion or package edit must
// never change a historical invoice. Older quotes may have no promotion.
function prices(order) {
  const deal = JSON.parse(order.payout_json).dailyDiscount;
  const valid = deal && Number.isSafeInteger(deal.discountAmount) && deal.discountAmount > 0 &&
    Number.isSafeInteger(deal.originalAmount) && deal.originalAmount - deal.discountAmount === order.base_amount &&
    deal.baseAmount === order.base_amount && Number.isInteger(deal.discountPercent);
  return [
    ['Harga paket', money(valid ? deal.originalAmount : order.base_amount)],
    ...(valid ? [['Diskon ' + deal.discountPercent + '%', '- ' + money(deal.discountAmount)]] : []),
    ['Kode unik', money(order.unique_code)]
  ];
}

export async function invoiceResponse(order) {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const [logo] = await doc.embedPdf(logoPage, [0]);
  const page = doc.addPage([595, 842]);
  const number = order.order_number;
  const simulation = Boolean(order.is_test);
  doc.setTitle('Invoice PosLoker - ' + number);
  doc.setAuthor('PosLoker.my.id');

  const rect = (x, top, width, height, color) =>
    page.drawRectangle({ x, y: 842 - top - height, width, height, color });
  function text(value, x, top, size, font = regular, color = navy, right = false) {
    const width = font.widthOfTextAtSize(value, size);
    page.drawText(value, { x: right ? x - width : x, y: 842 - top - size, size, font, color });
  }
  const label = (s, x, top) => text(s, x, top, 9, bold, muted);
  // Split long unbroken names too. Never substitute a different name for one
  // that cannot be represented in the standard PDF fonts.
  function field(value, x, top, width, maxLines, size = 13) {
    const s = [...value.normalize('NFC').replace(/\s+/g, ' ').trim()]
      .map(c => supported.has(c.codePointAt(0)) ? c : ' ').join('');
    let lines = [];
    for (; size >= 9; size--) {
      lines = [];
      let line = '';
      for (const c of s) {
        if (bold.widthOfTextAtSize(line + c, size) > width) {
          const split = line.lastIndexOf(' ') + 1 || line.length;
          lines.push(line.slice(0, split).trim());
          line = line.slice(split);
        }
        line += c;
      }
      lines.push(line.trim());
      if (lines.length <= maxLines) break;
    }
    for (const [i, line] of lines.slice(0, maxLines).entries()) {
      text(i === maxLines - 1 && lines.length > maxLines ? line.slice(0, -3) + '...' : line, x, top + i * (size + 3), size, bold);
    }
  }

  rect(0, 0, 595, 7, blue);
  rect(465, 0, 130, 7, gold);
  page.drawPage(logo, { x: 42, y: 761, width: 184, height: 184 * 48 / 252 });
  text('INVOICE', 553, 38, 29, bold, navy, true);
  text(simulation ? 'SIMULASI • BUKAN TAGIHAN' : 'Bukti pemesanan iklan', 553, 76, 11, bold, blue, true);
  rect(42, 111, 511, 1, rule);
  label('NOMOR PESANAN', 42, 132);
  text(number, 42, 150, 13, bold);
  label('TANGGAL PESANAN', 358, 132);
  text(invoiceDate(order.ordered_at_local), 358, 150, 12, bold);

  rect(42, 192, 511, 91, tint);
  label('PEMESAN', 58, 206);
  const name = order.customer_name.normalize('NFC');
  const supported = new Set(bold.getCharacterSet());
  field([...name].every(c => supported.has(c.codePointAt(0))) ? name : 'Pemesan ' + number, 58, 224, 265, 3);
  label('KOTA TUJUAN', 358, 206);
  field(order.city, 358, 224, 180, 3);

  const tutoring = order.package_name.startsWith('Promosi Les Privat · ');
  text(tutoring ? 'Promosi les privat' : 'Posting iklan lowongan kerja', 42, 315, 18, bold);
  label('PAKET', 42, 354);
  field(tutoring ? order.package_name.slice('Promosi Les Privat · '.length) : order.package_name, 42, 371, 511, 2, 15);
  rect(42, 424, 511, 1, rule);
  for (const [i, [key, value]] of prices(order).entries()) {
    text(key, 42, 445 + i * 29, 12, regular, muted);
    text(value, 553, 445 + i * 29, 12, bold, navy, true);
  }
  rect(42, 542, 511, 65, navy);
  rect(42, 542, 5, 65, gold);
  text('Total pembayaran', 61, 566, 13, bold, paper);
  text(money(order.amount), 534, 557, 24, bold, paper, true);

  const status = simulation ? 'Simulasi' : order.status === 'approved' ? 'Lunas'
    : order.status === 'rejected' ? 'Ditolak' : 'Menunggu verifikasi';
  label('STATUS PEMBAYARAN', 42, 645);
  text(status, 42, 665, 15, bold, blue);
  const note = simulation ? 'Dokumen simulasi. Jangan melakukan pembayaran.'
    : order.status === 'approved' ? 'Pembayaran untuk pesanan ini telah diverifikasi oleh PosLoker.'
    : 'Dokumen ini adalah bukti pemesanan iklan, bukan bukti pelunasan.';
  text(note, 42, 695, 11, regular, muted);
  rect(42, 765, 511, 1, rule);
  text('PosLoker.my.id', 42, 782, 11, bold, blue);
  text('Jasa posting iklan di media sosial', 553, 782, 10, regular, muted, true);

  return new Response(await doc.save({ useObjectStreams: false }), { headers: {
    'Content-Type': 'application/pdf',
    'Content-Disposition': 'attachment; filename="Invoice-PosLoker-' + number + '.pdf"',
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
  } });
}

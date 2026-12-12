import QRCode from 'qrcode';
import serifItalicUrl from '@fontsource/source-serif-4/files/source-serif-4-latin-400-italic.woff2?url';

// Renders a member's card on the white Yard Burger design (public/card-template-v3.jpg).
// The template already contains the lion logo, "YARD BURGER / COFFEE CLUB" and "THIS IS IT";
// we add the member's name (serif italic), the orange divider, the date they first joined
// and a large QR code (bottom right). The name and divider sit higher than in the original
// artwork so the QR can be as big as possible for easy scanning.
//
// Coordinates are in template pixels (2024 × 1276 ≈ CR80 card at ~600 dpi).
export const CARD_W = 2024;
export const CARD_H = 1276;

const LAYOUT = {
  name: { x: 1134, baseline: 612, size: 96, minSize: 52, maxWidth: 764 },
  divider: { x: 1134, y: 646, w: 764, h: 4, color: '#cd8b4f' },
  since: { x: 1134, labelBaseline: 900, labelSize: 22, dateBaseline: 946, dateSize: 30 },
  // 500 px ≈ 21 mm square; ~36 px of white kept between it and "THIS IS IT"
  qr: { x: 1398, y: 690, size: 500 },
};

const INK = '#2d313b'; // same slate as "COFFEE CLUB"

let templatePromise;
function loadTemplate() {
  templatePromise ||= new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => { templatePromise = null; reject(new Error('Could not load the card design')); };
    img.src = '/card-template-v3.jpg';
  });
  return templatePromise;
}

let fontsPromise;
function loadFonts() {
  fontsPromise ||= Promise.all([
    new FontFace('CardSerif', `url(${serifItalicUrl})`, { style: 'italic', weight: '400' }).load(),
    new FontFace('CardSans', 'url(/fonts/Montserrat.woff)', { weight: '100 900' }).load(),
  ]).then((faces) => faces.forEach((f) => document.fonts.add(f))).catch(() => { /* fall back to system fonts */ });
  return fontsPromise;
}

/** Returns a canvas with the finished card. */
export async function renderCard({ name, qr, since, timezone }) {
  const [img] = await Promise.all([loadTemplate(), loadFonts()]);
  const c = document.createElement('canvas');
  c.width = CARD_W; c.height = CARD_H;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, CARD_W, CARD_H);
  g.drawImage(img, 0, 0, CARD_W, CARD_H);

  // Member name — serif italic, shrinks to fit long names. Members registered with only a
  // phone number have the phone as their name; never print a phone number on the card.
  const N = LAYOUT.name;
  if (/^[\d\s+()./-]*$/.test(String(name || '').trim())) name = '';
  const font = (s) => `italic 400 ${s}px CardSerif, Georgia, "Times New Roman", serif`;
  let size = N.size;
  g.font = font(size);
  while (g.measureText(name).width > N.maxWidth && size > N.minSize) { size -= 2; g.font = font(size); }
  g.fillStyle = INK;
  g.fillText(name, N.x, N.baseline, N.maxWidth);

  const D = LAYOUT.divider;
  g.fillStyle = D.color;
  g.fillRect(D.x, D.y, D.w, D.h);

  // Activation date ("MEMBER SINCE 03 DEC 2026"), in the restaurant's time zone.
  if (since) {
    let day;
    try {
      day = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: timezone }).format(new Date(since));
    } catch {
      day = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(since));
    }
    const S = LAYOUT.since;
    const sans = (w, s) => `${w} ${s}px CardSans, "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
    const room = LAYOUT.qr.x - S.x - 36; // keep clear of the QR code
    if ('letterSpacing' in g) g.letterSpacing = '2px';
    g.font = sans(600, S.labelSize);
    g.fillStyle = '#8a8f99';
    g.fillText('MEMBER SINCE', S.x, S.labelBaseline, room);
    g.font = sans(600, S.dateSize);
    g.fillStyle = INK;
    g.fillText(day.toUpperCase(), S.x, S.dateBaseline, room);
    if ('letterSpacing' in g) g.letterSpacing = '0px';
  }

  // QR code, black on the white card.
  const Q = LAYOUT.qr;
  const qc = document.createElement('canvas');
  await QRCode.toCanvas(qc, qr, { errorCorrectionLevel: 'Q', margin: 0, width: Q.size, color: { dark: '#000000', light: '#ffffff' } });
  g.imageSmoothingEnabled = false;
  g.drawImage(qc, Q.x, Q.y, Q.size, Q.size);
  return c;
}

/** PNG data URL of the card. */
export async function cardDataUrl(card) {
  return (await renderCard(card)).toDataURL('image/png');
}

/**
 * The card as a one-page PDF that is exactly CR80 size (85.6 × 54 mm), image edge to edge.
 * Printing a PDF avoids browser print quirks (Safari ignores @page sizes and margins), so the
 * card printer (Badgy100) always gets a full-size card. Returns a blob: URL.
 */
export async function cardPdfUrl(card, { autoPrint = false } = {}) {
  const [{ jsPDF }, canvas] = await Promise.all([import('jspdf'), renderCard(card)]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [85.6, 54], compress: true });
  doc.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 85.6, 54, undefined, 'NONE');
  doc.setProperties({ title: `Yard Burger card ${card.cardNumber || ''}`.trim() });
  // Opens the print window as soon as the PDF shows (Chrome on Mac and Windows; Safari ignores it).
  if (autoPrint) doc.autoPrint({ variant: 'javascript' });
  return URL.createObjectURL(doc.output('blob'));
}

/** Trigger a download of the card as PNG. */
export async function downloadCard(card) {
  const url = await cardDataUrl(card);
  const a = document.createElement('a');
  a.href = url;
  a.download = `YardBurger_${String(card.name).replace(/[^a-z0-9]+/gi, '_')}_${card.cardNumber}.png`;
  a.click();
}

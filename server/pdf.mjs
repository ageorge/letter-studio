import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { SIGNATURE_MARKER } from './agent.mjs';

const SIZES = { a4: [595.28, 841.89], letter: [612, 792] };
const MARGIN = 72;
const FONT_SIZE = 11.5;
const LINE = 16;
const SIG_HEIGHT = 44;

// Characters outside the standard PDF fonts' WinAnsi set, with safe stand-ins.
const REPLACEMENTS = {
  '₹': 'Rs. ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ',
  '‐': '-', '‑': '-', '‒': '-', '−': '-', '→': '->',
  '←': '<-', '✓': 'v', '✔': 'v', '\t': '    ', '​': '',
};

export class UnsupportedCharactersError extends Error {
  constructor(chars) {
    super(`The built-in PDF font cannot draw: ${chars.join(' ')}`);
    this.chars = chars;
  }
}

function sanitize(text, supported) {
  let out = '';
  const missing = new Set();
  for (const ch of text.normalize('NFC')) {
    const mapped = REPLACEMENTS[ch] ?? ch;
    for (const c of mapped) {
      if (c === '\n' || supported.has(c.codePointAt(0))) out += c;
      else missing.add(c);
    }
  }
  if (missing.size) throw new UnsupportedCharactersError([...missing].slice(0, 12));
  return out;
}

function wrap(line, font, size, width) {
  if (!line) return [''];
  const words = line.split(/(\s+)/);
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current + word;
    if (font.widthOfTextAtSize(candidate, size) <= width || !current.trim()) {
      // Hard-break a single word that is wider than the line.
      if (font.widthOfTextAtSize(candidate, size) > width && !current.trim()) {
        let chunk = '';
        for (const ch of candidate) {
          if (font.widthOfTextAtSize(chunk + ch, size) > width) { lines.push(chunk); chunk = ''; }
          chunk += ch;
        }
        current = chunk;
      } else current = candidate;
    } else {
      lines.push(current.trimEnd());
      current = word.trimStart();
    }
  }
  lines.push(current.trimEnd());
  return lines;
}

/**
 * Render the letter to PDF. `signature` (optional) carries a PNG data URL and
 * the audit record; when present a signature-record page is appended.
 */
export async function renderLetterPdf({ text, paper = 'a4', title = 'Letter', signature = null }) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('Letter Studio');
  doc.setProducer('Letter Studio (pdf-lib)');
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const small = await doc.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  const body = sanitize(text, supported);

  const [pageW, pageH] = SIZES[paper] ?? SIZES.a4;
  const width = pageW - MARGIN * 2;
  let sigImage = null;
  if (signature?.imageDataUrl) {
    const bytes = Buffer.from(signature.imageDataUrl.split(',')[1], 'base64');
    sigImage = await doc.embedPng(bytes);
  }

  let page = doc.addPage([pageW, pageH]);
  let y = pageH - MARGIN;
  const ensure = (needed) => {
    if (y - needed < MARGIN) { page = doc.addPage([pageW, pageH]); y = pageH - MARGIN; }
  };

  for (const raw of body.split('\n')) {
    if (raw.trim() === SIGNATURE_MARKER) {
      ensure(SIG_HEIGHT + 4);
      if (sigImage) {
        const scale = Math.min(SIG_HEIGHT / sigImage.height, 200 / sigImage.width);
        page.drawImage(sigImage, {
          x: MARGIN, y: y - sigImage.height * scale, width: sigImage.width * scale, height: sigImage.height * scale,
        });
      }
      y -= SIG_HEIGHT + 4;
      continue;
    }
    for (const line of wrap(raw, font, FONT_SIZE, width)) {
      ensure(LINE);
      page.drawText(line, { x: MARGIN, y: y - FONT_SIZE, size: FONT_SIZE, font, color: rgb(0.08, 0.08, 0.1) });
      y -= LINE;
    }
  }

  const pages = doc.getPages();
  if (pages.length > 1) {
    pages.forEach((p, i) => p.drawText(`${i + 1} / ${pages.length}`, {
      x: pageW / 2 - 10, y: MARGIN / 2, size: 9, font: small, color: rgb(0.45, 0.45, 0.5),
    }));
  }

  if (signature) appendSignatureRecord(doc, { pageW, pageH, bold, small, sigImage, signature, title });
  return doc.save();
}

function appendSignatureRecord(doc, { pageW, pageH, bold, small, sigImage, signature, title }) {
  const page = doc.addPage([pageW, pageH]);
  const ink = rgb(0.1, 0.1, 0.15);
  const muted = rgb(0.4, 0.4, 0.45);
  let y = pageH - MARGIN;
  page.drawText('Electronic signature record', { x: MARGIN, y, size: 16, font: bold, color: ink });
  y -= 30;
  const rows = [
    ['Document', title],
    ['Signed by', signature.name],
    ...(signature.email ? [['Email', signature.email]] : []),
    ['Signed at (UTC)', signature.signedAt],
    ['Method', signature.method === 'typed' ? 'Typed signature' : 'Drawn signature'],
    ['Consent', 'Signer agreed to sign this document electronically.'],
    ['Document SHA-256', signature.documentHash],
  ];
  const safe = (s) => String(s).replace(/[–—]/g, '-').replace(/[^\x20-\x7e -ÿ]/g, '?');
  for (const [label, value] of rows) {
    page.drawText(label, { x: MARGIN, y, size: 9.5, font: bold, color: muted });
    const text = safe(value);
    const chunks = text.length > 64 ? [text.slice(0, 64), text.slice(64)] : [text];
    chunks.forEach((chunk, i) => page.drawText(chunk, { x: MARGIN + 120, y: y - i * 13, size: 9.5, font: small, color: ink }));
    y -= 13 * chunks.length + 8;
  }
  if (sigImage) {
    y -= 10;
    const scale = Math.min(50 / sigImage.height, 220 / sigImage.width);
    page.drawImage(sigImage, { x: MARGIN, y: y - sigImage.height * scale, width: sigImage.width * scale, height: sigImage.height * scale });
    y -= sigImage.height * scale + 20;
  }
  const note = [
    'The SHA-256 fingerprint identifies the exact letter text that was signed. Any change to the text',
    'produces a different fingerprint. This is a simple electronic signature created in Letter Studio;',
    'it is not a certified or qualified e-signature service. Check whether your recipient accepts it.',
  ];
  for (const line of note) { page.drawText(line, { x: MARGIN, y, size: 8.5, font: small, color: muted }); y -= 12; }
}

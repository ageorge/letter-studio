// Detects sensitive identifiers (bank details, government IDs, card numbers)
// and replaces them with readable placeholders BEFORE any text reaches the
// model. This is the primary privacy layer; the harness guardrails in
// guardrails.mjs are a second, independent layer.
//
// Values the user typed by hand into the letter itself are replaced with
// private tokens instead ([PRIVATE-1 Bank account number]). The model is told
// to copy those tokens unchanged, and the write_letter tool swaps the real
// values back in on the server, so the model never sees them but the user's
// own entries survive agent edits.

const luhn = (digits) => {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
};

const ibanValid = (raw) => {
  const s = raw.replace(/\s+/g, '').toUpperCase();
  if (s.length < 15 || s.length > 34) return false;
  const moved = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of moved) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
};

const digitCount = (s) => (s.match(/\d/g) ?? []).length;

/**
 * Each rule: pattern (global), label (placeholder text), optional `group`
 * (index of the capture group holding the value; the rest of the match, such
 * as the keyword "Account number:", is kept) and optional `valid` check.
 * Order matters: specific rules run before generic ones.
 */
export const RULES = [
  // --- United States -------------------------------------------------------
  { id: 'us-ssn', label: 'SSN', pattern: /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g },
  {
    id: 'us-ssn-labelled', label: 'SSN', group: 2,
    pattern: /\b((?:ssn|social\s+security(?:\s+(?:no\.?|number|#))?|itin)\s*(?:is|:|#|-)?\s*)(\d{3}[ -]?\d{2}[ -]?\d{4})\b/gi,
  },
  {
    id: 'us-routing', label: 'Routing number', group: 2,
    pattern: /\b((?:routing|aba|rtn)(?:\s+(?:transit\s+)?(?:no\.?|number|#))?\s*(?:is|:|#|-)?\s*)(\d{9})\b/gi,
  },
  {
    id: 'bank-account', label: 'Bank account number', group: 2,
    pattern: /\b((?:(?:bank|savings|current|checking|chequing)\s+)?(?:account|acct|a\/c)(?:\s+(?:no\.?|number|num|#))?\s*(?:is|:|#|-)?\s*)(\d[\d -]{4,22}\d)\b/gi,
    valid: (v) => digitCount(v) >= 6 && digitCount(v) <= 20,
  },
  // Labelled accounts, then cards (Luhn-checked) before the other unlabelled IDs.
  {
    id: 'card', label: 'Card number',
    pattern: /\b(?:\d[ -]?){12,18}\d\b/g,
    valid: (v) => { const d = v.replace(/\D/g, ''); return d.length >= 13 && d.length <= 19 && luhn(d); },
  },
  // --- India ---------------------------------------------------------------
  {
    id: 'in-aadhaar', label: 'Aadhaar number',
    pattern: /\b[2-9]\d{3}[ -]\d{4}[ -]\d{4}\b/g,
  },
  {
    id: 'in-aadhaar-labelled', label: 'Aadhaar number', group: 2,
    pattern: /\b((?:aadhaa?r|uidai|uid)(?:\s+(?:card\s+)?(?:no\.?|number|#))?\s*(?:is|:|#|-)?\s*)([2-9]\d{3}[ -]?\d{4}[ -]?\d{4})\b/gi,
  },
  { id: 'in-pan', label: 'PAN', pattern: /\b[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]\b/g },
  { id: 'in-ifsc', label: 'IFSC code', pattern: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g },
  // --- UK / Canada / international ------------------------------------------
  {
    id: 'uk-nino', label: 'National Insurance number',
    pattern: /\b(?!BG|GB|NK|KN|TN|NT|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z] ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/g,
  },
  {
    id: 'uk-sort-code', label: 'Sort code', group: 2,
    pattern: /\b(sort\s*code\s*(?:is|:|#|-)?\s*)(\d{2}-\d{2}-\d{2}|\d{6})\b/gi,
  },
  {
    id: 'ca-sin', label: 'SIN', group: 2,
    pattern: /\b((?:sin|social\s+insurance(?:\s+(?:no\.?|number|#))?)\s*(?:is|:|#|-)?\s*)(\d{3}[ -]?\d{3}[ -]?\d{3})\b/gi,
  },
  {
    id: 'iban', label: 'IBAN',
    pattern: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g, valid: ibanValid,
  },
  {
    id: 'passport', label: 'Passport number', group: 2,
    pattern: /\b(passport(?:\s+(?:no\.?|number|#))?\s*(?:is|:|#|-)?\s*)([A-Z0-9]{6,9})\b/gi,
    valid: (v) => /\d/.test(v),
  },
  // --- Bank accounts and cards ---------------------------------------------
  {
    id: 'card-security', label: 'Card security code', group: 3,
    pattern: /\b(cvv2?|cvc2?|card\s+security\s+code)(\s*(?:is|:|#|-)?\s*)(\d{3,4})\b/gi,
  },
  {
    // Not plain "PIN": in India "PIN code 682001" is a postal code.
    id: 'pin-otp', label: 'PIN', group: 3,
    pattern: /\b((?:atm|upi|debit\s+card|credit\s+card|card|bank)\s+pin|m-?pin|otp)(\s*(?:is|:|#|-)?\s*)(\d{4,8})\b/gi,
  },
];

const PRIVATE_TOKEN = /\[PRIVATE-(\d+) [^\]]+\]/g;

/**
 * Redact sensitive values in `text`.
 * mode 'placeholder' → "[Bank account number]" (user must fill it in later)
 * mode 'private'     → "[PRIVATE-n Bank account number]" and the original is
 *                      recorded in `vault` so it can be restored afterwards.
 */
export function redact(text, { mode = 'placeholder', vault = null } = {}) {
  if (typeof text !== 'string' || !text) return { text: text ?? '', findings: [] };
  const findings = [];
  let out = text;
  for (const rule of RULES) {
    out = out.replace(rule.pattern, (...m) => {
      const match = m[0];
      const value = rule.group ? m[rule.group] : match;
      if (!value || /^\[.*\]$/.test(value)) return match;
      if (rule.valid && !rule.valid(value)) return match;
      let replacement;
      if (mode === 'private' && vault) {
        vault.push(value);
        replacement = `[PRIVATE-${vault.length} ${rule.label}]`;
      } else {
        replacement = `[${rule.label}]`;
      }
      findings.push({ type: rule.label, rule: rule.id });
      if (!rule.group) return replacement;
      // Keep everything except the value itself (the keyword, separators).
      const idx = match.lastIndexOf(value);
      return match.slice(0, idx) + replacement + match.slice(idx + value.length);
    });
  }
  return { text: out, findings };
}

/** Replace [PRIVATE-n …] tokens with the vaulted originals. */
export function restorePrivate(text, vault) {
  if (!vault?.length) return text;
  return text.replace(PRIVATE_TOKEN, (token, n) => vault[Number(n) - 1] ?? token);
}

/** Group findings for display: [{ type: 'SSN', count: 1 }, …]. */
export function summarise(findings) {
  const counts = new Map();
  for (const f of findings) counts.set(f.type, (counts.get(f.type) ?? 0) + 1);
  return [...counts].map(([type, count]) => ({ type, count }));
}

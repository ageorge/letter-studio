import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact, restorePrivate } from '../server/redact.mjs';

const r = (t) => redact(t).text;

test('US identifiers', () => {
  assert.equal(r('My SSN is 123-45-6789.'), 'My SSN is [SSN].');
  assert.equal(r('social security number: 123456789'), 'social security number: [SSN]');
  assert.equal(r('Routing number 021000021'), 'Routing number [Routing number]');
  assert.equal(r('checking account # 000123456789'), 'checking account # [Bank account number]');
});

test('India identifiers', () => {
  assert.equal(r('Aadhaar 2345 6789 0123'), 'Aadhaar [Aadhaar number]');
  assert.equal(r('aadhar no: 234567890123'), 'aadhar no: [Aadhaar number]');
  assert.equal(r('PAN: ABCPE1234F'), 'PAN: [PAN]');
  assert.equal(r('A/c No. 50100123456789, IFSC HDFC0001234'), 'A/c No. [Bank account number], IFSC [IFSC code]');
});

test('UK, Canada, IBAN, passport', () => {
  assert.equal(r('NI number AB 12 34 56 C'), 'NI number [National Insurance number]');
  assert.equal(r('sort code 20-00-00'), 'sort code [Sort code]');
  assert.equal(r('SIN 046 454 286'), 'SIN [SIN]');
  assert.equal(r('IBAN GB82 WEST 1234 5698 7654 32'), 'IBAN [IBAN]');
  assert.equal(r('Passport No. K1234567'), 'Passport No. [Passport number]');
});

test('cards and secrets', () => {
  assert.equal(r('card 4111 1111 1111 1111 cvv 123'), 'card [Card number] cvv [Card security code]');
  assert.equal(r('ATM PIN: 4321 and OTP 552211'), 'ATM PIN: [PIN] and OTP [PIN]');
});

test('leaves ordinary letter content alone', () => {
  const safe = [
    'Leave from 22/12/2026 to 26/12/2026 (5 days).',
    'Kochi, Kerala - PIN code 682001',
    'Phone: +91 98765 43210',
    'Indane consumer number 1234567 with Rani Gas Enterprises',
    'Invoice 2026-12-04, December 4, 2026',
    'Employee ID: 10482',
    'Card number: [Card number]',
  ];
  for (const s of safe) assert.equal(r(s), s, s);
});

test('private tokens round-trip', () => {
  const vault = [];
  const { text } = redact('Account number: 50100123456789\nSSN 123-45-6789', { mode: 'private', vault });
  assert.match(text, /^Account number: \[PRIVATE-\d Bank account number\]\nSSN \[PRIVATE-\d SSN\]$/);
  assert.equal(restorePrivate(text, vault), 'Account number: 50100123456789\nSSN 123-45-6789');
});

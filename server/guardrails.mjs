import { guard } from '@openworkerai/harness-sdk';

// Second privacy layer, enforced by the OpenWorker harness itself. The app
// already redacts every prompt with redact.mjs; these rules catch anything that
// slips through (a new code path, a value the model invents) at three points:
//   userInput   – text sent to the model as the user's message
//   modelOutput – the assistant's chat reply
//   toolCalls   – arguments of letters.write_letter (the letter itself) and of
//                 memory_remember / memory_update (long-term agent memory)
//
// Patterns run in the Rust harness: Rust regex syntax, no look-around.
// Bump `version` when changing a rule.

const rules = () => [
  guard.creditCard({ action: 'redact', replacement: '[Card number]' }),
  guard.secrets({ action: 'redact', replacement: '[Secret]' }),
  guard.regex({ name: 'letters.us-ssn', pattern: '\\b\\d{3}-\\d{2}-\\d{4}\\b', action: 'redact', replacement: '[SSN]' }),
  guard.regex({
    name: 'letters.ssn-labelled',
    pattern: /\b(?:ssn|social security(?: number| no\.?)?|social insurance(?: number)?|sin)\s*[:#-]?\s*\d{3}[ -]?\d{2,3}[ -]?\d{3,4}\b/i,
    action: 'redact', replacement: '[SSN]',
  }),
  guard.regex({ name: 'letters.in-aadhaar', pattern: '\\b[2-9]\\d{3}[ -]\\d{4}[ -]\\d{4}\\b', action: 'redact', replacement: '[Aadhaar number]' }),
  guard.regex({ name: 'letters.in-pan', pattern: '\\b[A-Z]{3}[ABCFGHLJPT][A-Z]\\d{4}[A-Z]\\b', action: 'redact', replacement: '[PAN]' }),
  guard.regex({ name: 'letters.in-ifsc', pattern: '\\b[A-Z]{4}0[A-Z0-9]{6}\\b', action: 'redact', replacement: '[IFSC code]' }),
  guard.regex({
    name: 'letters.iban', pattern: '\\b[A-Z]{2}\\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,4})?\\b',
    action: 'redact', replacement: '[IBAN]',
  }),
  guard.regex({
    name: 'letters.bank-account',
    pattern: /\b(?:account|acct|a\/c)(?: no\.?| number| num| #)?\s*[:#-]?\s*\d[\d -]{4,22}\d\b/i,
    action: 'redact', replacement: 'Account number: [Bank account number]',
  }),
  guard.regex({
    name: 'letters.routing',
    pattern: /\b(?:routing|aba)(?: number| no\.?| #)?\s*[:#-]?\s*\d{9}\b/i,
    action: 'redact', replacement: 'Routing number: [Routing number]',
  }),
];

export function harnessGuardrails() {
  return {
    userInput: rules(),
    modelOutput: rules(),
    toolCalls: [
      { tools: ['letters.write_letter'], rules: rules() },
      // Nothing sensitive may be written into long-term agent memory.
      { tools: ['memory_remember', 'memory_update'], rules: rules() },
    ],
  };
}

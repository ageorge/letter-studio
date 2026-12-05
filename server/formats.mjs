// Regional letter-writing conventions the agent consults through the
// `letters.get_regional_format` tool. These are style conventions, not legal
// requirements. Countries not listed fall back to GENERIC with a note asking
// the model to apply that country's conventions from its own knowledge.

const UK_STYLE = {
  paper: 'A4',
  dateFormat: 'Day Month Year, no comma and no ordinal suffix (e.g. "4 December 2026")',
  layout: [
    "Sender's address (no name) at the top, traditionally right-aligned; plain left-aligned is also accepted",
    'Date below the sender address',
    "Recipient's name, title, organisation and address, left-aligned",
    'Salutation: "Dear Mr Smith," / "Dear Ms Patel," (no full stop after Mr/Ms/Dr) or "Dear Sir or Madam," if the name is unknown',
    'Optional bold subject line after the salutation (e.g. "Re: Annual leave request")',
    'Body in short paragraphs',
    'Closing: "Yours sincerely," when the recipient is named; "Yours faithfully," after "Dear Sir or Madam"',
    'Signature space, then typed full name and job title',
  ],
  tone: 'Polite, understated and concise. Avoid American spellings (use organise, colour, programme).',
};

const US_STYLE = {
  paper: 'US Letter (8.5 x 11 in)',
  dateFormat: 'Month Day, Year (e.g. "December 4, 2026")',
  layout: [
    'Full block format: everything left-aligned, no indentation, single-spaced with a blank line between sections',
    "Sender's name and address (or a letterhead) at the top",
    'Date',
    "Recipient's name, title, company and address",
    'Optional subject line, e.g. "RE: Paid Time Off Request – December 22–26, 2026"',
    'Salutation: "Dear Ms. Johnson:" (colon in formal business letters; comma is acceptable in less formal ones). Periods after Mr./Ms./Dr.',
    'Body: direct opening sentence stating the purpose, then supporting details, then a clear request or next step',
    'Closing: "Sincerely," (or "Best regards," for less formal), followed by signature space and typed name',
  ],
  tone: 'Direct, confident and courteous. Lead with the request. Use American spelling.',
};

export const FORMATS = {
  'united states': {
    ...US_STYLE,
    letterTypes: {
      leave:
        'Workplace leave in the US is usually requested through HR/manager, often by email; a letter should state the dates, the type of leave (PTO, sick, unpaid, parental), coverage/hand-over arrangements, and offer to discuss. Do not cite specific statutes (e.g. FMLA) unless the user mentioned them.',
      vacation:
        'Call it "PTO" or "vacation". State exact dates, total working days, how work will be covered, and that you will be reachable or not. Keep it to 3 short paragraphs.',
      resignation:
        'State the last working day (typically two weeks\' notice), thank the employer, offer help with the transition. Keep it brief and positive.',
    },
  },
  india: {
    paper: 'A4',
    dateFormat: 'DD Month YYYY (e.g. "4 December 2026") or DD/MM/YYYY (e.g. "04/12/2026"). Never MM/DD.',
    layout: [
      'Formal letters commonly begin with "To," on its own line, followed by the recipient\'s designation (e.g. "The HR Manager" / "The Principal"), organisation and address/city, left-aligned',
      'Sender details may appear either at the top-left (before "To,") or after the signature with "From,"; for workplace letters the sender\'s name, designation and employee ID follow the closing',
      'Date on its own line (left-aligned, usually above "To," or just before the subject)',
      'A "Subject:" line is expected and important, e.g. "Subject: Application for casual leave from 22/12/2026 to 26/12/2026"',
      'Salutation: "Respected Sir/Madam," (schools, government, senior management) or "Dear Sir/Madam," / "Dear Mr. Sharma," in corporate settings',
      'Body: state the request and reason politely; for leave, give the dates, number of days and the reason, mention hand-over and reachability',
      'Common closing line before the sign-off: "I request you to kindly grant me leave for the above-mentioned period." / "Thanking you,"',
      'Closing: "Yours sincerely," (named recipient) or "Yours faithfully," (Sir/Madam); "Yours obediently," is used only in school/student letters',
      'Signature space, then name, designation, employee ID/department (use placeholders if unknown)',
    ],
    tone: 'Respectful and courteous, slightly more formal than the US. British spelling. Polite phrases such as "kindly" are normal.',
    letterTypes: {
      leave:
        'Leave applications use a clear Subject line naming the leave type (casual, sick, earned/privilege, maternity) and the exact dates. Mention the number of days and that work will be handed over.',
      vacation:
        'Usually phrased as an "earned leave" or "privilege leave" application; include dates, number of days, travel plans only if the user wants, and hand-over arrangements.',
      resignation:
        'Mention the notice period as per the employment contract (commonly 30–90 days) and the last working day; request relieving and experience letters.',
    },
  },
  'united kingdom': {
    ...UK_STYLE,
    letterTypes: {
      leave: 'Refer to "annual leave" or "holiday". State dates and number of working days, cover arrangements, and that you have checked your remaining entitlement if the user says so.',
      vacation: 'In the UK this is "annual leave" / "holiday", not "vacation". Use those words.',
      resignation: 'State the notice period from the contract and the last working day; thank the employer briefly.',
    },
  },
  canada: {
    ...US_STYLE,
    dateFormat: 'Month Day, Year (e.g. "December 4, 2026"); write the month in words to avoid ambiguity',
    tone: 'Courteous and direct. Canadian spelling (colour, centre, cheque) but US-style "-ize" endings are common. If the recipient is in Quebec, the user may want French.',
    letterTypes: {
      vacation: 'Refer to "vacation" and give exact dates and coverage.',
    },
  },
  australia: {
    ...UK_STYLE,
    dateFormat: 'Day Month Year (e.g. "4 December 2026")',
    tone: 'Professional but friendly and plain-spoken. "Kind regards," is a very common closing in workplace letters; "Yours sincerely," for formal ones. Australian/British spelling.',
    letterTypes: {
      leave: 'Refer to "annual leave", "personal/carer\'s leave" or "long service leave" as appropriate.',
    },
  },
  'new zealand': {
    ...UK_STYLE,
    tone: 'Plain, friendly and professional. "Kind regards," or "Ngā mihi," are common closings. British spelling.',
  },
  ireland: { ...UK_STYLE },
  singapore: {
    ...UK_STYLE,
    tone: 'Formal and concise, British spelling. Subject lines are common in workplace letters.',
  },
  'united arab emirates': {
    ...UK_STYLE,
    dateFormat: 'Day Month Year (e.g. "4 December 2026") or DD/MM/YYYY',
    tone: 'Formal and respectful. Include employee ID and department if workplace-related. Arabic or English depending on the recipient; default to English unless asked.',
  },
  germany: {
    paper: 'A4 (DIN 5008 layout)',
    dateFormat: 'DD.MM.YYYY (e.g. "04.12.2026"), or "4. Dezember 2026", placed right-aligned or in the info block',
    layout: [
      'Sender block at the top (name, street, postcode city)',
      'Recipient address block on the left',
      'Place and date, right-aligned (e.g. "Berlin, 04.12.2026")',
      'Subject line (Betreff) in bold WITHOUT the word "Betreff:"',
      'Salutation: "Sehr geehrte Frau Müller," / "Sehr geehrter Herr Schmidt," / "Sehr geehrte Damen und Herren,"',
      'Body begins with a lowercase word after the comma (German convention)',
      'Closing: "Mit freundlichen Grüßen" (no comma), then signature space and typed name',
    ],
    tone: 'Formal, precise and factual. If writing in English for a German recipient, keep the DIN 5008 structure but English phrasing.',
  },
  france: {
    paper: 'A4',
    dateFormat: '"Ville, le 4 décembre 2026" (place and date, right-aligned)',
    layout: [
      'Sender details top-left; recipient details top-right below them',
      'Place and date, right-aligned',
      '"Objet :" subject line',
      'Salutation: "Madame, Monsieur," or "Madame," / "Monsieur," (no surname)',
      'Body in formal register (vous)',
      'Formal closing formula, e.g. "Je vous prie d\'agréer, Madame, Monsieur, l\'expression de mes salutations distinguées."',
      'Signature with typed name',
    ],
    tone: 'Very formal. Use the closing formula; it repeats the salutation.',
  },
  japan: {
    paper: 'A4',
    dateFormat: '"2026年12月4日" (or era format 令和8年12月4日) in Japanese; "4 December 2026" in English',
    layout: [
      'Japanese business letters (ビジネス文書) for internal requests such as leave (休暇届/休暇申請書) are short and form-like: date top-right, recipient (e.g. 人事部長 〇〇様) top-left, sender (department and name) right-aligned, centred title (e.g. 休暇届), then 記 / 以上 with the details itemised',
      'External formal letters open with 拝啓 + seasonal greeting and close with 敬具',
      'In English, use a formal British-style business letter',
    ],
    tone: 'Very polite (keigo). Express apology for any inconvenience (ご迷惑をおかけしますが…). Keep the reason brief (e.g. 私用のため for personal reasons).',
  },
  philippines: {
    ...US_STYLE,
    tone: 'Formal and very polite; "Respectfully yours," or "Very truly yours," are common. Address superiors with titles ("Sir/Ma\'am").',
  },
  nigeria: {
    ...UK_STYLE,
    tone: 'Formal and respectful, British spelling. Subject lines are common; "Yours faithfully," is widely used.',
  },
  'south africa': { ...UK_STYLE },
  pakistan: {
    ...UK_STYLE,
    tone: 'Similar to Indian conventions: "Respected Sir/Madam," and a Subject line are common. British spelling.',
  },
};

const ALIASES = {
  us: 'united states', usa: 'united states', 'united states of america': 'united states', america: 'united states',
  uk: 'united kingdom', 'great britain': 'united kingdom', britain: 'united kingdom', england: 'united kingdom',
  scotland: 'united kingdom', wales: 'united kingdom', 'northern ireland': 'united kingdom',
  uae: 'united arab emirates', dubai: 'united arab emirates', 'abu dhabi': 'united arab emirates',
  bharat: 'india', deutschland: 'germany', nz: 'new zealand',
};

const GENERIC = {
  paper: 'A4',
  dateFormat: "Use the country's customary date format and write the month in words to avoid ambiguity",
  layout: [
    'Sender details, date, recipient details, subject line, salutation, body, closing, signature space, typed name',
  ],
  tone: 'Formal and courteous.',
};

const LETTER_PAPER = new Set(['united states', 'canada', 'philippines', 'mexico', 'chile', 'colombia']);

export function normaliseCountry(country) {
  const key = String(country ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return ALIASES[key] ?? key;
}

/** US Letter for North-American-style countries, A4 everywhere else. */
export function paperSize(country) {
  return LETTER_PAPER.has(normaliseCountry(country)) ? 'letter' : 'a4';
}

export function regionalFormat(country, letterType) {
  const key = normaliseCountry(country);
  const found = FORMATS[key];
  const base = found ?? GENERIC;
  const type = String(letterType ?? '').toLowerCase();
  const typeKey = Object.keys(base.letterTypes ?? {}).find((k) => type.includes(k));
  return {
    country: country,
    known: Boolean(found),
    paper: base.paper,
    dateFormat: base.dateFormat,
    layout: base.layout,
    tone: base.tone,
    letterTypeNotes: typeKey ? base.letterTypes[typeKey] : null,
    note: found
      ? 'Follow these conventions unless the user asks otherwise.'
      : `No built-in guide for "${country}". Apply that country's standard formal letter conventions from your own knowledge (layout, date format, salutation and closing).`,
  };
}

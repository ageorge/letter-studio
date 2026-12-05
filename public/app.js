const MARKER = '[SIGNATURE]';
const $ = (id) => document.getElementById(id);

const COUNTRIES = ['Argentina', 'Australia', 'Austria', 'Bangladesh', 'Belgium', 'Brazil', 'Canada', 'Chile', 'China', 'Colombia',
  'Czech Republic', 'Denmark', 'Egypt', 'Finland', 'France', 'Germany', 'Ghana', 'Greece', 'Hong Kong', 'Hungary', 'India',
  'Indonesia', 'Ireland', 'Israel', 'Italy', 'Japan', 'Kenya', 'Malaysia', 'Mexico', 'Morocco', 'Nepal', 'Netherlands',
  'New Zealand', 'Nigeria', 'Norway', 'Pakistan', 'Peru', 'Philippines', 'Poland', 'Portugal', 'Qatar', 'Romania',
  'Saudi Arabia', 'Singapore', 'South Africa', 'South Korea', 'Spain', 'Sri Lanka', 'Sweden', 'Switzerland', 'Taiwan',
  'Thailand', 'Turkey', 'Ukraine', 'United Arab Emirates', 'United Kingdom', 'United States', 'Vietnam'];

const state = {
  letter: null,
  busy: false,
  dirty: false,
  saveTimer: null,
  assistantEl: null,
  activity: new Map(),
};

// ---------------------------------------------------------------- helpers
function toast(text, ms = 3500) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.hidden = true; }, ms);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
    body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body,
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try { const j = await res.json(); message = j.error ?? message; Object.assign(res, { data: j }); } catch {}
    const err = new Error(message);
    err.response = res;
    throw err;
  }
  return res;
}

/** Read an NDJSON response, calling onEvent for each line. */
async function readStream(res, onEvent) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) onEvent(JSON.parse(line));
    }
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer));
}

const fmtTime = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// ---------------------------------------------------------------- routing
function currentId() { return new URLSearchParams(location.search).get('letter'); }

async function route() {
  const id = currentId();
  if (id) {
    try {
      const letter = await (await api(`/api/letters/${encodeURIComponent(id)}`)).json();
      openStudio(letter);
      if (letter.busy) setBusy(true, { poll: true });
      return;
    } catch {
      history.replaceState(null, '', '/');
    }
  }
  showStart();
}

async function showStart() {
  $('studioView').hidden = true;
  $('startView').hidden = false;
  loadMemory();
  try {
    const list = await (await api('/api/letters')).json();
    $('recent').hidden = list.length === 0;
    $('recentList').replaceChildren(...list.slice(0, 8).map((l) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = `/?letter=${encodeURIComponent(l.id)}`;
      const title = document.createElement('span');
      title.textContent = l.title + (l.signed ? '  ✓ signed' : '');
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = fmtTime(l.updatedAt);
      a.append(title, meta);
      li.append(a);
      return li;
    }));
  } catch { /* recent list is optional */ }
}

window.addEventListener('popstate', route);

// ---------------------------------------------------------------- saved details (agent memory)
function renderMemory(entries) {
  $('memoryCard').hidden = entries.length === 0;
  $('senderName').placeholder = entries.length ? 'Leave blank to use your saved name' : 'Full name';
  $('recipient').placeholder = entries.length ? 'Leave blank to use a saved recipient' : 'e.g. Ms. Sarah Lee, HR Manager, Acme Corp';
  $('memoryList').replaceChildren(...entries.map((e) => {
    const li = document.createElement('li');
    const text = document.createElement('div');
    const title = document.createElement('b');
    title.textContent = e.summary || 'Saved detail';
    const body = document.createElement('span');
    body.textContent = e.content;
    text.append(title, body);
    const forget = document.createElement('button');
    forget.type = 'button';
    forget.className = 'link';
    forget.textContent = 'Forget';
    forget.addEventListener('click', () => forgetMemory({ ids: [e.id] }, forget));
    li.append(text, forget);
    return li;
  }));
}

async function loadMemory() {
  try { renderMemory(await (await api('/api/memory')).json()); } catch { /* optional */ }
}

async function forgetMemory(body, button) {
  if (body.all && !confirm('Forget all saved details? The agent will ask for them again in your next letter.')) return;
  const buttons = [...document.querySelectorAll('#memoryCard button')];
  buttons.forEach((b) => { b.disabled = true; });
  if (button) button.textContent = 'Forgetting…';
  try {
    const { entries } = await (await api('/api/memory/forget', { method: 'POST', body })).json();
    renderMemory(entries);
    toast('Forgotten. The agent will no longer use those details.');
  } catch (error) {
    toast(error.message);
    loadMemory();
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
}
$('forgetAll').addEventListener('click', () => forgetMemory({ all: true }));

// ---------------------------------------------------------------- intake form
$('countries').replaceChildren(...COUNTRIES.map((c) => Object.assign(document.createElement('option'), { value: c })));

function letterTypeValue() {
  const v = $('letterType').value;
  return v === '__other' ? $('otherType').value.trim() : v;
}

$('letterType').addEventListener('change', () => {
  $('otherTypeField').hidden = $('letterType').value !== '__other';
  refreshFormatHint();
});
$('country').addEventListener('change', refreshFormatHint);
$('country').addEventListener('blur', refreshFormatHint);

async function refreshFormatHint() {
  const country = $('country').value.trim();
  const hint = $('formatHint');
  if (!country) { hint.hidden = true; return; }
  try {
    const f = await (await api(`/api/format?country=${encodeURIComponent(country)}&type=${encodeURIComponent(letterTypeValue())}`)).json();
    hint.replaceChildren();
    const b = document.createElement('b');
    b.textContent = f.known ? `${country} format: ` : `${country}: `;
    const text = f.known
      ? `${f.paperSize === 'letter' ? 'US Letter' : 'A4'} paper · dates as ${f.dateFormat.split(' (')[0]} · ${f.tone.split('.')[0]}.`
      : `No built-in guide, so the agent will apply ${country}'s standard formal letter conventions. ${f.paperSize === 'letter' ? 'US Letter' : 'A4'} paper.`;
    hint.append(b, document.createTextNode(text));
    hint.hidden = false;
  } catch { hint.hidden = true; }
}

$('briefForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('formError');
  err.hidden = true;
  const body = {
    country: $('country').value.trim(),
    letterType: letterTypeValue(),
    scenario: $('scenario').value.trim(),
    senderName: $('senderName').value.trim(),
    recipient: $('recipient').value.trim(),
    senderDetails: $('senderDetails').value.trim(),
    dates: $('dates').value.trim(),
    language: $('language').value.trim(),
    tone: $('tone').value,
  };
  const problem = !body.country ? 'Please enter the country the letter is for — the format depends on it.'
    : !body.letterType ? 'Please choose a letter type.'
    : body.scenario.length < 10 ? 'Describe your situation in a sentence or two.' : null;
  if (problem) { err.textContent = problem; err.hidden = false; return; }

  $('generateBtn').disabled = true;
  try {
    const res = await api('/api/letters', { method: 'POST', body });
    let opened = false;
    await readStream(res, (ev) => {
      if (!opened && ev.type === 'letter') {
        opened = true;
        history.pushState(null, '', `/?letter=${encodeURIComponent(ev.letter.id)}`);
        openStudio(ev.letter);
        setBusy(true);
        return;
      }
      handleStreamEvent(ev);
    });
  } catch (error) {
    err.textContent = error.message;
    err.hidden = false;
  } finally {
    $('generateBtn').disabled = false;
    if (state.busy) setBusy(false);
  }
});

// ---------------------------------------------------------------- studio
function openStudio(letter) {
  $('startView').hidden = true;
  $('studioView').hidden = false;
  state.letter = letter;
  state.dirty = false;
  $('letterTitle').textContent = letter.title;
  $('letterMeta').textContent = `${letter.country} · ${letter.paper === 'letter' ? 'US Letter' : 'A4'} · ${letter.language ?? 'English'}`;
  $('paper').dataset.paper = letter.paper;
  renderMessages(letter.messages ?? []);
  renderPaper(letter.text);
  renderSignatureState(letter);
  setSaveState('Saved');
}

function renderMessages(messages) {
  $('messages').replaceChildren(...messages.flatMap((m) => {
    const li = document.createElement('li');
    li.className = `msg ${m.role}${m.status && m.status !== 'completed' ? ' failed' : ''}`;
    li.textContent = m.text;
    return m.privacy?.length ? [li, privacyNote(m.privacy)] : [li];
  }));
  scrollChat();
}

function scrollChat() { const m = $('messages'); m.scrollTop = m.scrollHeight; }

function addUserMessage(text) {
  const li = document.createElement('li');
  li.className = 'msg user';
  li.textContent = text;
  $('messages').append(li);
  scrollChat();
  return li;
}

/** "Hidden from the AI: SSN, Bank account number (2)". */
function privacyNote(items) {
  const note = document.createElement('li');
  note.className = 'privacy-note';
  const list = items.map((i) => (i.count > 1 ? `${i.type} (${i.count})` : i.type)).join(', ');
  note.textContent = `🔒 Hidden from the AI: ${list}. The agent only saw placeholders. Values you typed into the letter yourself are kept; anything else stays a [placeholder] for you to fill in.`;
  return note;
}

function startAssistantMessage() {
  const li = document.createElement('li');
  li.className = 'msg assistant';
  const activity = document.createElement('div');
  activity.className = 'activity';
  const text = document.createElement('div');
  text.innerHTML = '<span class="typing">Thinking…</span>';
  li.append(activity, text);
  $('messages').append(li);
  state.assistantEl = { li, activity, text };
  state.activity = new Map();
  scrollChat();
}

function handleStreamEvent(ev) {
  const a = state.assistantEl;
  switch (ev.type) {
    case 'user': {
      // The server's copy is what the model saw (sensitive values redacted).
      if (state.pendingUserEl) state.pendingUserEl.textContent = ev.text;
      else addUserMessage(ev.text);
      state.pendingUserEl = null;
      if (!state.assistantEl) startAssistantMessage();
      break;
    }
    case 'privacy': {
      const target = state.assistantEl?.li;
      const note = privacyNote(ev.items);
      if (target) target.before(note); else $('messages').append(note);
      scrollChat();
      break;
    }
    case 'letter':
      if (ev.letter.id !== state.letter?.id) return;
      applyServerLetter(ev.letter, { fromAgent: true });
      break;
    case 'text':
      if (a) { a.text.textContent = ev.text; scrollChat(); }
      break;
    case 'activity': {
      if (!a) break;
      let chip = state.activity.get(ev.id);
      if (!chip) {
        chip = document.createElement('span');
        a.activity.append(chip);
        state.activity.set(ev.id, chip);
      }
      chip.className = `chip ${ev.status}`;
      chip.textContent = ev.label;
      scrollChat();
      break;
    }
    case 'notice':
      toast(ev.text);
      break;
    case 'memory': {
      if (ev.action === 'recalled') break;
      const note = document.createElement('li');
      note.className = 'memory-note';
      const what = ev.summary ? `: ${ev.summary}` : '';
      note.textContent = ev.action === 'forgotten' ? `🗑 Forgotten${what}`
        : ev.action === 'updated' ? `💾 Updated your saved details${what}`
        : `💾 Saved for future letters${what}`;
      const target = state.assistantEl?.li;
      if (target) target.after(note); else $('messages').append(note);
      scrollChat();
      break;
    }
    case 'done':
      if (a) {
        a.text.textContent = ev.text || 'Done.';
        if (ev.status !== 'completed') a.li.classList.add('failed');
        a.activity.querySelectorAll('.chip.running').forEach((c) => { c.className = 'chip done'; });
      }
      state.assistantEl = null;
      setBusy(false);
      scrollChat();
      break;
  }
}

function applyServerLetter(letter, { fromAgent = false } = {}) {
  const prev = state.letter;
  state.letter = letter;
  if (fromAgent || letter.text !== serializePaper()) {
    renderPaper(letter.text);
    state.dirty = false;
    setSaveState(fromAgent && prev && prev.version !== letter.version ? 'Updated by agent' : 'Saved');
  }
  if (prev?.signature && !letter.signature && letter.signatureVoided) {
    toast('The letter changed after signing, so the signature was removed. Sign again when ready.', 5000);
  }
  renderSignatureState(letter);
}

function setBusy(busy, { poll = false } = {}) {
  state.busy = busy;
  $('sendBtn').disabled = busy;
  $('stopBtn').hidden = !busy;
  $('signBtn').disabled = busy;
  $('paper').contentEditable = busy ? 'false' : editableMode();
  $('paperEmpty').textContent = busy ? 'The agent is drafting your letter…' : 'The letter is empty. Ask the agent to write it, or start typing.';
  if (busy && poll) pollUntilIdle();
}

async function pollUntilIdle() {
  // The page was reloaded while a run was in progress; the run continues on
  // the server, so poll until it finishes and show the saved result.
  while (state.busy && state.letter) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const letter = await (await api(`/api/letters/${encodeURIComponent(state.letter.id)}`)).json();
      if (!letter.busy) { openStudio(letter); setBusy(false); return; }
      applyServerLetter(letter, { fromAgent: true });
    } catch { return; }
  }
}

function editableMode() {
  // plaintext-only keeps pasted formatting out; fall back where unsupported.
  const probe = document.createElement('div');
  probe.contentEditable = 'plaintext-only';
  return probe.contentEditable === 'plaintext-only' ? 'plaintext-only' : 'true';
}

// ---------------------------------------------------------------- paper editor
function signatureSlot() {
  const span = document.createElement('span');
  span.className = 'sig-slot';
  span.contentEditable = 'false';
  span.dataset.sig = '1';
  const sig = state.letter?.signature;
  if (sig) {
    span.classList.add('signed');
    const img = document.createElement('img');
    img.src = sig.imageDataUrl;
    img.alt = `Signature of ${sig.name}`;
    span.append(img);
  } else {
    const p = document.createElement('span');
    p.className = 'sig-prompt';
    p.textContent = '✎ Click to sign';
    span.append(p);
    span.addEventListener('click', openSignDialog);
  }
  return span;
}

function renderPaper(text) {
  const paper = $('paper');
  const nodes = [];
  const lines = (text ?? '').split('\n');
  lines.forEach((line, i) => {
    if (line.trim() === MARKER) nodes.push(signatureSlot());
    else nodes.push(document.createTextNode(line));
    if (i < lines.length - 1) nodes.push(document.createTextNode('\n'));
  });
  paper.replaceChildren(...nodes);
  $('paperEmpty').hidden = Boolean(text);
  if (!state.busy) paper.contentEditable = editableMode();
}

function serializePaper() {
  let out = '';
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) out += child.data;
      else if (child.dataset?.sig) out += MARKER;
      else if (child.nodeName === 'BR') out += '\n';
      else if (child.nodeName === 'DIV' || child.nodeName === 'P') {
        if (out && !out.endsWith('\n')) out += '\n';
        walk(child);
      } else walk(child);
    }
  };
  walk($('paper'));
  return out.replace(/ /g, ' ');
}

function setSaveState(text, dirty = false) {
  const el = $('saveState');
  el.textContent = text;
  el.classList.toggle('dirty', dirty);
}

$('paper').addEventListener('input', () => {
  if (state.busy) return;
  state.dirty = true;
  $('paperEmpty').hidden = true;
  setSaveState('Editing…', true);
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(saveEdits, 900);
});

async function saveEdits() {
  clearTimeout(state.saveTimer);
  if (!state.dirty || !state.letter) return;
  const text = serializePaper();
  setSaveState('Saving…', true);
  try {
    const letter = await (await api(`/api/letters/${encodeURIComponent(state.letter.id)}/text`, { method: 'PUT', body: { text } })).json();
    const hadSig = Boolean(state.letter.signature);
    state.letter = letter;
    state.dirty = serializePaper() !== text;
    setSaveState(state.dirty ? 'Editing…' : 'Saved', state.dirty);
    if (hadSig && !letter.signature) {
      toast('You edited a signed letter, so the signature was removed. Sign again when ready.', 5000);
      renderPaper(serializePaper());
    }
    renderSignatureState(letter);
  } catch (error) {
    setSaveState('Not saved', true);
    toast(error.message);
  }
}

// ---------------------------------------------------------------- chat
async function sendChat(message) {
  if (!message || state.busy || !state.letter) return;
  clearTimeout(state.saveTimer);
  const text = serializePaper();
  state.pendingUserEl = addUserMessage(message);
  startAssistantMessage();
  setBusy(true);
  try {
    const res = await api(`/api/letters/${encodeURIComponent(state.letter.id)}/messages`, {
      method: 'POST', body: { message, text },
    });
    state.dirty = false;
    await readStream(res, handleStreamEvent);
  } catch (error) {
    handleStreamEvent({ type: 'done', status: 'failed', text: error.message });
  } finally {
    if (state.busy) setBusy(false);
  }
}

$('chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('chatInput');
  const message = input.value.trim();
  if (!message) return;
  input.value = '';
  sendChat(message);
});
$('chatInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('chatForm').requestSubmit(); }
});
$('suggestions').addEventListener('click', (e) => {
  if (e.target.tagName === 'BUTTON') sendChat(e.target.textContent);
});
$('stopBtn').addEventListener('click', async () => {
  if (!state.letter) return;
  await api(`/api/letters/${encodeURIComponent(state.letter.id)}/cancel`, { method: 'POST' }).catch(() => {});
});

// ---------------------------------------------------------------- toolbar
$('copyBtn').addEventListener('click', async () => {
  const text = serializePaper().split('\n').map((l) => (l.trim() === MARKER ? '' : l)).join('\n');
  await navigator.clipboard.writeText(text);
  toast('Letter copied to clipboard.');
});
$('printBtn').addEventListener('click', () => window.print());
$('pdfBtn').addEventListener('click', downloadPdf);

async function downloadPdf() {
  if (!state.letter) return;
  if (state.dirty) await saveEdits();
  $('pdfBtn').disabled = true;
  try {
    const res = await fetch(`/api/letters/${encodeURIComponent(state.letter.id)}/pdf`);
    if (res.status === 422) {
      const j = await res.json();
      toast(`This letter uses characters (${j.chars.join(' ')}) the built-in PDF font can't draw. Choose "Save as PDF" in the print dialog instead.`, 7000);
      setTimeout(() => window.print(), 600);
      return;
    }
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not create the PDF.');
    const blob = await res.blob();
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'letter.pdf';
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch (error) {
    toast(error.message);
  } finally {
    $('pdfBtn').disabled = false;
  }
}

function renderSignatureState(letter) {
  const banner = $('sigBanner');
  const sig = letter.signature;
  banner.classList.remove('voided');
  if (sig) {
    banner.replaceChildren();
    const text = document.createElement('span');
    text.textContent = `✓ Signed by ${sig.name} on ${fmtTime(sig.signedAt)} · fingerprint `;
    const code = document.createElement('code');
    code.textContent = sig.documentHash.slice(0, 16) + '…';
    code.title = sig.documentHash;
    const remove = document.createElement('button');
    remove.className = 'link';
    remove.textContent = 'Remove signature';
    remove.addEventListener('click', async () => {
      const updated = await (await api(`/api/letters/${encodeURIComponent(letter.id)}/signature`, { method: 'DELETE' })).json();
      state.letter = updated;
      renderPaper(serializePaper());
      renderSignatureState(updated);
    });
    banner.append(text, code, remove);
    banner.hidden = false;
    $('signBtn').textContent = 'Signed ✓';
  } else if (letter.signatureVoided) {
    banner.textContent = 'The signature was removed because the letter changed after signing. Sign again when the letter is final.';
    banner.classList.add('voided');
    banner.hidden = false;
    $('signBtn').textContent = 'E-sign';
  } else {
    banner.hidden = true;
    $('signBtn').textContent = 'E-sign';
  }
}

// ---------------------------------------------------------------- signing
const pad = $('sigPad');
const ctx = pad.getContext('2d');
let signMode = 'draw';
let drawing = false;
let hasInk = false;

function clearPad() {
  ctx.clearRect(0, 0, pad.width, pad.height);
  hasInk = false;
}

function padPoint(e) {
  const r = pad.getBoundingClientRect();
  return [(e.clientX - r.left) * (pad.width / r.width), (e.clientY - r.top) * (pad.height / r.height)];
}

pad.addEventListener('pointerdown', (e) => {
  if (signMode !== 'draw') return;
  drawing = true;
  pad.setPointerCapture(e.pointerId);
  ctx.beginPath();
  ctx.moveTo(...padPoint(e));
});
pad.addEventListener('pointermove', (e) => {
  if (!drawing) return;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#13235b';
  ctx.lineTo(...padPoint(e));
  ctx.stroke();
  hasInk = true;
});
['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => pad.addEventListener(t, () => { drawing = false; }));
$('clearPad').addEventListener('click', () => { clearPad(); if (signMode === 'type') $('typedSig').value = ''; });

function drawTyped() {
  clearPad();
  const text = $('typedSig').value.trim();
  if (!text) return;
  let size = 72;
  ctx.fillStyle = '#13235b';
  ctx.textBaseline = 'middle';
  do {
    ctx.font = `italic ${size}px "Snell Roundhand", "Brush Script MT", "Segoe Script", "Lucida Handwriting", cursive`;
    size -= 4;
  } while (ctx.measureText(text).width > pad.width - 40 && size > 20);
  ctx.fillText(text, 20, pad.height / 2);
  hasInk = true;
}

document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => {
  signMode = tab.dataset.mode;
  document.querySelectorAll('.tab').forEach((t) => {
    t.classList.toggle('active', t === tab);
    t.setAttribute('aria-selected', String(t === tab));
  });
  $('typedField').hidden = signMode !== 'type';
  pad.style.cursor = signMode === 'draw' ? 'crosshair' : 'default';
  if (signMode === 'type') {
    if (!$('typedSig').value) $('typedSig').value = $('signName').value || state.letter?.brief?.senderName || '';
    drawTyped();
  } else clearPad();
}));
$('typedSig').addEventListener('input', drawTyped);

function openSignDialog() {
  if (!state.letter || state.busy) return;
  if (state.letter.signature) { toast('Already signed. Remove the signature first to sign again.'); return; }
  if (!serializePaper().includes(MARKER)) {
    toast('This letter has no signature line. Ask the agent to "add a signature line", then sign.', 5000);
    return;
  }
  $('signError').hidden = true;
  if (!$('signName').value) $('signName').value = state.letter.brief?.senderName ?? '';
  $('signConsent').checked = false;
  clearPad();
  if (signMode === 'type') drawTyped();
  $('signDialog').showModal();
}

$('signBtn').addEventListener('click', openSignDialog);
$('signCancel').addEventListener('click', () => $('signDialog').close());

$('signForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('signError');
  err.hidden = true;
  const name = $('signName').value.trim();
  const problem = !hasInk ? 'Draw or type your signature first.'
    : !name ? 'Enter your full name.'
    : !$('signConsent').checked ? 'Tick the box to agree to sign electronically.' : null;
  if (problem) { err.textContent = problem; err.hidden = false; return; }
  $('signSubmit').disabled = true;
  try {
    const letter = await (await api(`/api/letters/${encodeURIComponent(state.letter.id)}/signature`, {
      method: 'POST',
      body: {
        name,
        email: $('signEmail').value.trim(),
        method: signMode === 'type' ? 'typed' : 'drawn',
        imageDataUrl: trimmedSignature(),
        consent: true,
        text: serializePaper(),
      },
    })).json();
    state.letter = letter;
    state.dirty = false;
    renderPaper(letter.text);
    renderSignatureState(letter);
    setSaveState('Saved');
    $('signDialog').close();
    toast('Signed. Download the PDF to get the signed copy with its signature record.');
  } catch (error) {
    err.textContent = error.message;
    err.hidden = false;
  } finally {
    $('signSubmit').disabled = false;
  }
});

/** Crop the signature canvas to its ink so it sits neatly on the line. */
function trimmedSignature() {
  const { width, height } = pad;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 10) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return pad.toDataURL('image/png');
  const p = 6;
  minX = Math.max(0, minX - p); minY = Math.max(0, minY - p);
  maxX = Math.min(width - 1, maxX + p); maxY = Math.min(height - 1, maxY + p);
  const out = document.createElement('canvas');
  out.width = maxX - minX + 1;
  out.height = maxY - minY + 1;
  out.getContext('2d').drawImage(pad, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

// ---------------------------------------------------------------- boot
$('homeLink').addEventListener('click', (e) => {
  e.preventDefault();
  history.pushState(null, '', '/');
  state.letter = null;
  showStart();
});

api('/api/config').then((r) => r.json()).then((c) => { $('modelBadge').textContent = `Agent: ${c.provider} · ${c.model}`; }).catch(() => {});
route();

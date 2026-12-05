import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttemptOutput } from '@openworkerai/harness-sdk';
import { startLetterAgent, providerFromEnv, SIGNATURE_MARKER } from './agent.mjs';
import { LetterStore, publicLetter, hashText } from './store.mjs';
import { paperSize, regionalFormat } from './formats.mjs';
import { renderLetterPdf, UnsupportedCharactersError } from './pdf.mjs';
import { redact, summarise } from './redact.mjs';
import { MemoryMirror } from './memory-mirror.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(root, process.env.DATA_DIR ?? '.data');
const PORT = Number(process.env.PORT ?? 4310);
const HOST = process.env.HOST ?? '127.0.0.1';

const store = new LetterStore(path.join(dataDir, 'letters'));
await store.load();
const memory = new MemoryMirror(path.join(dataDir, 'memory.json'));
await memory.load();
const { provider, model } = providerFromEnv();
// letterId -> original values behind [PRIVATE-n …] tokens, for the current
// turn only. Kept in memory, never sent to the model or written to disk here.
const vaults = new Map();
const { harness, agent } = await startLetterAgent({
  stateDir: path.join(dataDir, 'harness'), store, provider, model, vaults,
  memoryScope: process.env.MEMORY_SCOPE ?? 'letter-studio/local-user',
});
console.log(`Harness ready (pid ${harness.pid}); model ${provider.name}/${model}`);

const liveSessions = new Map(); // letterId -> Session
const activeRuns = new Set(); // letterIds with a turn in progress

async function sessionFor(letter) {
  let session = liveSessions.get(letter.id);
  if (session) return session;
  if (letter.sessionRef) {
    try { session = await agent.resumeSession(letter.sessionRef); }
    catch (error) { console.warn(`Could not resume session for ${letter.id}: ${error.message}`); }
  }
  if (!session) {
    session = await agent.newSession();
    await store.attachSession(letter.id, session);
  }
  liveSessions.set(letter.id, session);
  return session;
}

const TOOL_LABELS = {
  get_regional_format: 'Checking regional letter format',
  write_letter: 'Writing the letter',
  memory_search: 'Recalling your saved details',
  memory_read: 'Reading your saved details',
  memory_remember: 'Saving your details for next time',
  memory_update: 'Updating your saved details',
  memory_forget: 'Forgetting saved details',
};

/**
 * Watch raw journal events for the agent's memory tools and keep the
 * MemoryMirror in step. `calls` holds tool arguments by call id between
 * tool_started and tool_finished. Returns a UI event or null.
 */
async function observeMemory(item, calls) {
  const { type, data } = item.event;
  if (type === 'tool_started' && /^memory_/.test(String(data?.name).split(/__|\./).pop())) {
    calls.set(data.call_id, { name: data.name, args: data.arguments });
  } else if (type === 'tool_finished' && calls.has(data?.call_id)) {
    const { name, args } = calls.get(data.call_id);
    calls.delete(data.call_id);
    return memory.apply(name, args, data.result);
  }
  return null;
}
const toolLabel = (name = '') => TOOL_LABELS[String(name).split(/__|\./).pop()] ?? `Running ${name}`;

/** Run one agent turn and stream NDJSON progress to the browser. */
async function streamTurn(req, res, letter, prompt, { visibleUserText, findings = [], vault = null }) {
  if (activeRuns.has(letter.id)) {
    return res.status(409).json({ error: 'The agent is already working on this letter.' });
  }
  activeRuns.add(letter.id);
  res.writeHead(200, {
    'content-type': 'application/x-ndjson; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  // Closing the browser connection stops our observation only; the durable
  // run continues and its letter updates are saved by the tool callback.
  const send = (obj) => { if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(obj) + '\n'); };
  send({ type: 'letter', letter: publicLetter(letter) });
  // Echo the text exactly as the model will see it (after redaction).
  send({ type: 'user', text: visibleUserText });
  const hidden = summarise(findings);
  if (hidden.length) send({ type: 'privacy', items: hidden });
  if (vault?.length) vaults.set(letter.id, vault);
  const guardrailHits = [];

  try {
    await store.addMessage(letter.id, { role: 'user', text: visibleUserText, ...(hidden.length ? { privacy: hidden } : {}) });
    const session = await sessionFor(letter);
    const display = new AttemptOutput();
    let shownText = '';
    let shownVersion = letter.version;
    const run = await session.send(prompt, {
      limits: { maxModelCalls: 10, maxOutputTokens: 40_000, maxOutputTokensPerCall: 8000 },
    });
    const memoryCalls = new Map();
    for await (const item of run.events()) {
      display.apply(item);
      if (display.text !== shownText) { shownText = display.text; send({ type: 'text', text: shownText }); }
      const memoryEvent = await observeMemory(item, memoryCalls);
      if (memoryEvent && memoryEvent.action !== 'recalled') send(memoryEvent);
      // Harness guardrails (second layer) report each check; note redactions.
      if (item.event.type === 'safety_evaluation' && item.event.data?.outcome === 'redacted') {
        const { phase, check, matchCount } = item.event.data;
        guardrailHits.push({ phase, check, matchCount });
        console.warn('Harness guardrail redacted content', { phase, check, matchCount });
      }
      const s = item.summary;
      if (s?.type === 'tool_started') send({ type: 'activity', id: s.callId, label: toolLabel(s.tool), status: 'running' });
      if (s?.type === 'tool_finished') send({ type: 'activity', id: s.callId, label: toolLabel(s.tool), status: 'done' });
      if (s?.type === 'provider_error') send({ type: 'notice', text: 'The model provider returned an error; retrying if possible.' });
      const current = store.get(letter.id);
      if (current.version !== shownVersion) {
        shownVersion = current.version;
        send({ type: 'letter', letter: publicLetter(current) });
      }
    }
    const result = await run.result();
    const final = store.get(letter.id);
    if (final.version !== shownVersion) send({ type: 'letter', letter: publicLetter(final) });

    let reply;
    if (result.status === 'completed') reply = result.finalOutput ?? display.text;
    else {
      display.interrupt();
      if (result.providerError) {
        const { category, httpStatus, requestId, code } = result.providerError;
        console.error('Provider error', { category, httpStatus, requestId, code });
      }
      const hint = {
        configuration: 'The model provider rejected the request. Check the API key, the LLM_MODEL name and that the account has credit.',
        authentication: 'The model provider did not accept the API key. Check ANTHROPIC_API_KEY / OPENAI_API_KEY in .env.',
        rate_limit: 'The model provider is rate-limiting requests. Wait a moment and try again.',
      }[String(result.providerError?.category ?? '').toLowerCase()];
      reply = result.status === 'cancelled'
        ? 'Stopped.'
        : `The agent could not finish (${result.status}${result.providerError?.category ? `: ${result.providerError.category}` : ''}). ${hint ?? 'Try again.'} Your letter is unchanged since the last saved version.`;
    }
    if (guardrailHits.length) {
      send({ type: 'notice', text: 'The safety filter replaced sensitive numbers in the agent\'s output with placeholders.' });
    }
    await store.addMessage(letter.id, { role: 'assistant', text: reply, status: result.status });
    send({ type: 'done', status: result.status, text: reply });
  } catch (error) {
    console.error('Turn failed', error);
    send({ type: 'done', status: 'failed', text: 'Something went wrong talking to the agent. Check the server log and try again.' });
  } finally {
    vaults.delete(letter.id);
    activeRuns.delete(letter.id);
    res.end();
  }
}

function todayFor(country) {
  const now = new Date();
  return `${now.toISOString().slice(0, 10)} (ISO). Write it in ${country}'s customary date format.`;
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function firstPrompt(f) {
  const lines = [
    `Please write a ${f.letterType} letter.`,
    '',
    `Country (apply its regional letter format): ${f.country}`,
    `Language: ${f.language || 'English'}`,
    `Tone: ${f.tone || 'Formal'}`,
    `Today's date: ${todayFor(f.country)}`,
    '',
    `From (sender): ${f.senderName || '[not provided]'}`,
    f.senderDetails && `Sender details (role, organisation, address, ID): ${f.senderDetails}`,
    `To (recipient): ${f.recipient || '[not provided]'}`,
    f.dates && `Relevant dates: ${f.dates}`,
    '',
    'Situation / use case, in the user\'s words:',
    f.scenario,
  ];
  return lines.filter((l) => l !== undefined && l !== '').join('\n').replace(/\n{3,}/g, '\n\n');
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-content-type-options', 'nosniff');
  next();
});
app.use(express.static(path.join(root, 'public')));

app.get('/api/config', (req, res) => res.json({ provider: provider.name, model, signatureMarker: SIGNATURE_MARKER }));

app.get('/api/format', (req, res) => {
  const country = str(req.query.country, 80);
  if (!country) return res.status(400).json({ error: 'country is required' });
  res.json({ ...regionalFormat(country, str(req.query.type, 80)), paperSize: paperSize(country) });
});

app.get('/api/letters', (req, res) => res.json(store.list()));

// ---- Agent memory: what the agent remembers about the user -----------------
app.get('/api/memory', (req, res) => res.json(memory.list()));

let forgetting = false;
app.post('/api/memory/forget', async (req, res) => {
  const ids = req.body?.all === true
    ? memory.list().map((e) => e.id)
    : (Array.isArray(req.body?.ids) ? req.body.ids : []).filter((id) => typeof id === 'string');
  const targets = ids.map((id) => memory.get(id)).filter(Boolean).map(({ id, revision }) => ({ id, revision }));
  if (!targets.length) return res.json({ entries: memory.list() });
  if (forgetting) return res.status(409).json({ error: 'Already forgetting details. Try again in a moment.' });
  forgetting = true;
  try {
    // Only the agent can change harness memory, so run a short maintenance
    // turn in a throwaway session that shares the same memory scope.
    const session = await agent.newSession();
    const run = await session.send([
      'Maintenance request from the Letter Studio app (not a letter).',
      'Delete exactly these saved memory entries with memory_forget, using the given id and expected_revision.',
      'If a revision is stale, memory_read the entry and retry with its current revision. Do not delete anything else and do not save anything.',
      `FORGET MEMORY ENTRIES: ${JSON.stringify(targets)}`,
    ].join('\n'), { limits: { maxModelCalls: targets.length * 2 + 4, maxOutputTokens: 8000, maxOutputTokensPerCall: 2000 } });
    const calls = new Map();
    for await (const item of run.events()) await observeMemory(item, calls);
    const result = await run.result();
    const left = targets.filter((t) => memory.get(t.id));
    if (result.status !== 'completed' || left.length) {
      return res.status(502).json({ error: `Could not forget ${left.length || 'some'} saved detail(s). Try again.`, entries: memory.list() });
    }
    res.json({ entries: memory.list() });
  } catch (error) {
    console.error('Forget failed', error);
    res.status(500).json({ error: 'Could not forget saved details.' });
  } finally {
    forgetting = false;
  }
});

app.get('/api/letters/:id', (req, res) => {
  const letter = store.get(req.params.id);
  if (!letter) return res.status(404).json({ error: 'Letter not found' });
  res.json({ ...publicLetter(letter), busy: activeRuns.has(letter.id) });
});

app.post('/api/letters', async (req, res) => {
  const b = req.body ?? {};
  const fields = {
    country: str(b.country, 80),
    letterType: str(b.letterType, 80),
    language: str(b.language, 40) || 'English',
    tone: str(b.tone, 40) || 'Formal',
    senderName: str(b.senderName, 120),
    senderDetails: str(b.senderDetails, 600),
    recipient: str(b.recipient, 600),
    dates: str(b.dates, 200),
    scenario: str(b.scenario, 4000),
  };
  if (!fields.country) return res.status(400).json({ error: 'Please choose the country the letter is for.' });
  if (!fields.letterType) return res.status(400).json({ error: 'Please choose a letter type.' });
  if (fields.scenario.length < 10) return res.status(400).json({ error: 'Describe your situation in a sentence or two.' });

  // Privacy: replace bank details, ID and card numbers with placeholders
  // before anything is stored in the brief or sent to the model.
  const findings = [];
  for (const key of ['senderName', 'senderDetails', 'recipient', 'dates', 'scenario']) {
    const r = redact(fields[key]);
    fields[key] = r.text;
    findings.push(...r.findings);
  }

  const letter = await store.create({
    title: `${fields.letterType} – ${fields.country}`,
    country: fields.country,
    letterType: fields.letterType,
    language: fields.language,
    paper: paperSize(fields.country),
    brief: fields,
  });
  const visible = `${fields.letterType} for ${fields.country}: ${fields.scenario}`;
  await streamTurn(req, res, letter, firstPrompt(fields), { visibleUserText: visible, findings });
});

app.post('/api/letters/:id/messages', async (req, res) => {
  const letter = store.get(req.params.id);
  if (!letter) return res.status(404).json({ error: 'Letter not found' });
  const rawMessage = str(req.body?.message, 4000);
  if (!rawMessage) return res.status(400).json({ error: 'Type a message.' });
  const { text: message, findings } = redact(rawMessage);
  if (typeof req.body?.text === 'string' && !activeRuns.has(letter.id)) {
    await store.setText(letter.id, req.body.text.replace(/\r\n?/g, '\n').slice(0, 20_000), { by: 'user', summary: 'Manual edit' });
  }
  const current = store.get(letter.id);
  // Values the user typed into the letter go to the model as [PRIVATE-n …]
  // tokens; write_letter puts the originals back after the model edits.
  const vault = [];
  const letterForModel = redact(current.text, { mode: 'private', vault });
  findings.push(...letterForModel.findings);
  const prompt = [
    `Current letter text (may include my manual edits; keep them unless I ask otherwise):`,
    '<<<LETTER',
    letterForModel.text || '(empty)',
    'LETTER>>>',
    '',
    `Country: ${current.country}. Today's date: ${todayFor(current.country)}`,
    '',
    `My request: ${message}`,
  ].join('\n');
  await streamTurn(req, res, current, prompt, { visibleUserText: message, findings, vault });
});

app.post('/api/letters/:id/cancel', async (req, res) => {
  const session = liveSessions.get(req.params.id);
  if (session && activeRuns.has(req.params.id)) await session.cancel();
  res.json({ ok: true });
});

app.put('/api/letters/:id/text', async (req, res) => {
  const letter = store.get(req.params.id);
  if (!letter) return res.status(404).json({ error: 'Letter not found' });
  if (activeRuns.has(letter.id)) return res.status(409).json({ error: 'The agent is editing this letter. Try again when it finishes.' });
  if (typeof req.body?.text !== 'string') return res.status(400).json({ error: 'text is required' });
  const updated = await store.setText(letter.id, req.body.text.replace(/\r\n?/g, '\n').slice(0, 20_000), { by: 'user', summary: 'Manual edit' });
  res.json(publicLetter(updated));
});

const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
app.post('/api/letters/:id/signature', async (req, res) => {
  const letter = store.get(req.params.id);
  if (!letter) return res.status(404).json({ error: 'Letter not found' });
  if (activeRuns.has(letter.id)) return res.status(409).json({ error: 'Wait for the agent to finish before signing.' });
  const b = req.body ?? {};
  const name = str(b.name, 120);
  const email = str(b.email, 200);
  if (!name) return res.status(400).json({ error: 'Enter your full name.' });
  if (b.consent !== true) return res.status(400).json({ error: 'Please agree to sign electronically.' });
  if (typeof b.imageDataUrl !== 'string' || b.imageDataUrl.length > 600_000 || !PNG_DATA_URL.test(b.imageDataUrl)) {
    return res.status(400).json({ error: 'Signature image is missing or too large.' });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'That email address looks invalid.' });
  if (typeof b.text === 'string') {
    await store.setText(letter.id, b.text.replace(/\r\n?/g, '\n').slice(0, 20_000), { by: 'user', summary: 'Manual edit' });
  }
  const current = store.get(letter.id);
  if (!current.text.includes(SIGNATURE_MARKER)) {
    return res.status(400).json({ error: 'The letter has no signature line. Ask the agent to add one, or add a line with [SIGNATURE].' });
  }
  const updated = await store.setSignature(letter.id, {
    name, email: email || null,
    method: b.method === 'typed' ? 'typed' : 'drawn',
    imageDataUrl: b.imageDataUrl,
    signedAt: new Date().toISOString(),
    documentHash: hashText(current.text),
  });
  res.json(publicLetter(updated));
});

app.delete('/api/letters/:id/signature', async (req, res) => {
  const letter = store.get(req.params.id);
  if (!letter) return res.status(404).json({ error: 'Letter not found' });
  res.json(publicLetter(await store.setSignature(letter.id, null)));
});

app.get('/api/letters/:id/pdf', async (req, res) => {
  const letter = store.get(req.params.id);
  if (!letter) return res.status(404).json({ error: 'Letter not found' });
  if (!letter.text) return res.status(400).json({ error: 'The letter is empty.' });
  try {
    const bytes = await renderLetterPdf({ text: letter.text, paper: letter.paper, title: letter.title, signature: letter.signature });
    const filename = `${letter.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'letter'}${letter.signature ? '-signed' : ''}.pdf`;
    res.setHeader('content-type', 'application/pdf');
    res.setHeader('content-disposition', `attachment; filename="${filename}"`);
    res.end(Buffer.from(bytes));
  } catch (error) {
    if (error instanceof UnsupportedCharactersError) {
      return res.status(422).json({ error: error.message, fallback: 'print', chars: error.chars });
    }
    console.error('PDF failed', error);
    res.status(500).json({ error: 'Could not create the PDF.' });
  }
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

const server = app.listen(PORT, HOST, () => console.log(`Letter Studio at http://${HOST}:${PORT}`));

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`${signal}: shutting down`);
  server.close();
  server.closeIdleConnections?.();
  await harness.shutdown().catch(() => {});
  process.exit(0);
}
process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

// Deterministic OpenAI-compatible Chat Completions endpoint for offline
// testing of transport, tools and UI. It does not test writing quality.
//
//   npm run mock-llm            # listens on 127.0.0.1:4599
//   LLM_PROVIDER=mock npm start
//
// Turn logic: no tool results yet -> call get_regional_format; one result ->
// call write_letter with a canned letter shaped by the detected country;
// otherwise -> short final message.
import { createServer } from 'node:http';
import { appendFileSync } from 'node:fs';

const PORT = Number(process.env.MOCK_LLM_PORT ?? 4599);
// Optional: append every request's messages to this file (privacy tests).
const CAPTURE = process.env.MOCK_LLM_CAPTURE;

const LETTERS = {
  india: `04/12/2026

To,
The HR Manager
[Company name]
[City]

Subject: Application for leave from 22/12/2026 to 26/12/2026

Respected Sir/Madam,

I am writing to request leave for five working days, from 22 December 2026 to 26 December 2026, to attend my sister's wedding in Kochi.

My colleague Priya has kindly agreed to handle my pending work during this period, and I will complete a full hand-over before I leave. I will be reachable on my phone for anything urgent.

I request you to kindly grant me leave for the above-mentioned period.

Thanking you,

Yours sincerely,

[SIGNATURE]
[Your name]
Senior Analyst, Finance
Employee ID: [Your employee ID]`,
  default: `[Your name]
[Your address]

December 4, 2026

[Recipient name]
[Company name]
[Company address]

RE: Paid Time Off Request – December 22–26, 2026

Dear [Recipient name]:

I would like to request paid time off from Monday, December 22 through Friday, December 26, 2026 (five working days) to attend a family wedding.

Priya has agreed to cover my open tickets, and I will share a hand-over note before I leave.

Please let me know if these dates work for the team.

Sincerely,

[SIGNATURE]
[Your name]`,
};

function chunk(id, delta, finish = null) {
  return `data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: 'mock-letter-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;
}

function plan(body) {
  const messages = body.messages ?? [];
  const lastUser = [...messages].reverse().findIndex((m) => m.role === 'user');
  const sinceUser = lastUser < 0 ? messages : messages.slice(messages.length - lastUser);
  const toolResults = sinceUser.filter((m) => m.role === 'tool');
  const userText = JSON.stringify(messages.filter((m) => m.role === 'user').map((m) => m.content));
  const lastText = String(messages.filter((m) => m.role === 'user').at(-1)?.content ?? '');
  const tools = (body.tools ?? []).map((t) => t.function?.name ?? '');
  const find = (suffix) => tools.find((n) => n.endsWith(suffix)) ?? suffix;
  const hasMemory = tools.some((n) => n.endsWith('memory_search'));
  const isIndia = /india/i.test(userText);

  // App maintenance turn: forget the listed memory entries one by one.
  const forget = /FORGET MEMORY ENTRIES: (\[.*\])/.exec(lastText);
  if (forget) {
    const list = JSON.parse(forget[1]);
    const next = list[toolResults.length];
    if (next) return { tool: find('memory_forget'), args: { id: next.id, expected_revision: next.revision } };
    return { text: 'Done. I have forgotten those details.' };
  }

  // Memory: what the user typed this time, and what an earlier search returned.
  const typedName = /From \(sender\): (.+)/.exec(lastText)?.[1];
  const senderName = typedName && !/not provided/.test(typedName) ? typedName.trim() : null;
  const typedDetails = /Sender details[^:]*: (.+)/.exec(lastText)?.[1]?.trim() ?? null;
  const searchResult = toolResults.map((m) => String(m.content)).find((c) => /Name: /.test(c)) ?? '';
  const rememberedName = /Name: ([^;"\\]+)/.exec(searchResult)?.[1]?.trim() ?? null;
  const name = senderName ?? rememberedName;

  const isNewLetter = /^Please write a/.test(lastText);
  const steps = [];
  if (isNewLetter && hasMemory) steps.push('search');
  steps.push('format', 'write');
  if (isNewLetter && hasMemory && senderName && senderName !== rememberedName) steps.push('remember');
  const step = steps[toolResults.length];

  if (step === 'search') return { tool: find('memory_search'), args: { query: '' } };
  if (step === 'format') {
    return { tool: find('get_regional_format'), args: { country: isIndia ? 'India' : 'United States', letter_type: 'leave request' } };
  }
  if (step === 'write') {
    let content = isIndia ? LETTERS.india : LETTERS.default;
    // Follow-up turns: keep the user's current letter (as a real model would),
    // including any [PRIVATE-n …] tokens, and apply the request on top.
    const current = /<<<LETTER\n([\s\S]*?)\nLETTER>>>/.exec(lastText)?.[1];
    if (current && current !== '(empty)') {
      content = current;
      const request = /My request: (.*)$/m.exec(lastText)?.[1] ?? '';
      if (/\[SSN\]/.test(request)) content = content.replace('[SIGNATURE]', 'SSN: [SSN]\n\n[SIGNATURE]');
    } else if (name) {
      content = content.replaceAll('[Your name]', name);
    }
    // Privacy test: simulate a model that writes sensitive numbers itself.
    if (/leak test/i.test(userText)) content += '\n\nSSN 219-09-9999. Bank account number 123456789012.';
    if (/shorter/i.test(userText.slice(-400))) content = content.replace(/\n\nMy colleague[^\n]+/, '').replace(/\n\nPriya has[^\n]+/, '');
    return { tool: find('write_letter'), args: { content, change_summary: 'Drafted the letter' } };
  }
  if (step === 'remember') {
    return {
      tool: find('memory_remember'),
      args: { summary: 'Sender profile: name and role', content: `Name: ${senderName}${typedDetails ? `; Details: ${typedDetails}` : ''}` },
    };
  }
  const used = !senderName && rememberedName ? ` I used your saved details (${rememberedName}).` : '';
  return { text: `I've drafted the letter using ${isIndia ? 'Indian' : 'US'} formal letter conventions.${used} Fill in the [placeholders] before sending.` };
}

createServer(async (req, res) => {
  if (req.method !== 'POST' || !req.url.endsWith('/chat/completions')) {
    res.writeHead(404).end();
    return;
  }
  let raw = '';
  for await (const c of req) raw += c;
  const body = JSON.parse(raw || '{}');
  if (CAPTURE) appendFileSync(CAPTURE, JSON.stringify(body.messages ?? []) + '\n');
  const step = plan(body);
  const id = `mock-${Date.now()}`;
  const usage = { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 };

  if (!body.stream) {
    const message = step.tool
      ? { role: 'assistant', content: null, tool_calls: [{ id: `call_${Date.now()}`, type: 'function', function: { name: step.tool, arguments: JSON.stringify(step.args) } }] }
      : { role: 'assistant', content: step.text };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id, object: 'chat.completion', model: 'mock-letter-model', choices: [{ index: 0, message, finish_reason: step.tool ? 'tool_calls' : 'stop' }], usage }));
    return;
  }

  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  if (step.tool) {
    res.write(chunk(id, { role: 'assistant', tool_calls: [{ index: 0, id: `call_${Date.now()}`, type: 'function', function: { name: step.tool, arguments: '' } }] }));
    const args = JSON.stringify(step.args);
    for (let i = 0; i < args.length; i += 200) {
      res.write(chunk(id, { tool_calls: [{ index: 0, function: { arguments: args.slice(i, i + 200) } }] }));
    }
    res.write(chunk(id, {}, 'tool_calls'));
  } else {
    res.write(chunk(id, { role: 'assistant', content: '' }));
    for (const word of step.text.split(/(?<= )/)) {
      res.write(chunk(id, { content: word }));
      await new Promise((r) => setTimeout(r, 15));
    }
    res.write(chunk(id, {}, 'stop'));
  }
  if (body.stream_options?.include_usage) {
    res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: 'mock-letter-model', choices: [], usage })}\n\n`);
  }
  res.end('data: [DONE]\n\n');
}).listen(PORT, '127.0.0.1', () => console.log(`Mock LLM at http://127.0.0.1:${PORT}/v1`));

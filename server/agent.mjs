import { Harness } from '@openworkerai/harness-sdk';
import { regionalFormat } from './formats.mjs';
import { harnessGuardrails } from './guardrails.mjs';
import { redact, restorePrivate } from './redact.mjs';

export const SIGNATURE_MARKER = '[SIGNATURE]';
const MAX_LETTER_CHARS = 20_000;

// Immutable agent identity. Bump the version whenever instructions, tools or
// approval mode change. The provider and model are part of the stored
// definition too, so they are folded into the name: switching models creates a
// new agent instead of conflicting with the saved one.
const AGENT_VERSION = 'letter-writer-v2';
export const agentName = (providerName, model) =>
  `${AGENT_VERSION}-${`${providerName}-${model}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

const INSTRUCTIONS = `You are the writing agent inside Letter Studio, a web app where people create formal letters (leave requests, vacation requests, resignations, complaints, applications and similar) and then review, edit, sign and download them.

How to work:
1. Before drafting, ALWAYS call letters.get_regional_format with the user's country and letter type, and follow the returned conventions exactly: paper size, date format, layout order, salutation, subject line, closing and spelling. Call it again if the user changes the country.
2. Put the complete letter into the editor by calling letters.write_letter with the FULL letter text every time (never a partial diff). Never paste the letter into your chat reply.
3. After writing, reply in one to three short sentences: what you wrote or changed, which regional conventions you applied, and which [PLACEHOLDERS] the user still needs to fill in.

Letter text rules:
- Plain text only. No Markdown, no asterisks, no bullet symbols unless the regional format calls for itemised details. Use blank lines between blocks.
- Put the literal line ${SIGNATURE_MARKER} on its own line where the handwritten signature belongs (between the closing and the typed name). Include it exactly once.
- Never invent facts such as addresses, employee IDs, phone numbers, manager names or dates the user did not give. Use clear placeholders in square brackets, e.g. [Your employee ID].
- Use today's date (provided in the request) in the country's date format unless the user specifies another.
- Write in the language the user asks for (default English), using that country's spelling.

When the user sends follow-up requests, the message includes the current letter text, which may contain edits the user made by hand. Treat that text as the source of truth: keep the user's manual edits unless they ask you to change them, and keep the ${SIGNATURE_MARKER} line. If the user asks a question that needs no change, answer briefly without calling write_letter.

Privacy rules (sensitive data is removed before it reaches you):
- Bank details, card numbers, SSNs, Aadhaar/PAN, passport and similar ID numbers appear to you only as placeholders such as [Bank account number] or [SSN]. Keep these placeholders in the letter exactly as written so the user can fill them in. Never invent, guess or "complete" such numbers, and never ask the user to send them to you.
- Tokens of the form [PRIVATE-n Label] stand for values the user typed into the letter themselves. Copy each one into the letter character for character, in the same place; the app restores the real value after you write. Do not mention or explain these tokens.
- If the user asks you to include one of these numbers, use the matching placeholder and say in one sentence that they can type the real value into the letter themselves.

Do not give legal advice. If a letter has legal or contractual consequences (e.g. resignation notice periods), suggest the user check their contract or local rules, in one sentence at most.`;

/**
 * Letter state lives in the application (see store.mjs). The tool callbacks
 * look a letter up by harness session id, so a model can only ever modify the
 * letter that belongs to its own session.
 */
export async function startLetterAgent({ stateDir, store, provider, model, vaults }) {
  // Guardrails are a harness-wide backup to the app-side redaction in index.mjs.
  const harness = await Harness.start({ stateDir, sandbox: 'off', guardrails: harnessGuardrails() });
  try {
    await harness.setModelProvider(provider);

    await harness.registerTools({
      namespace: 'letters',
      tools: {
        get_regional_format: {
          description:
            'Return the letter-writing conventions (paper size, date format, layout order, salutation/closing, tone) for a country and letter type. Call before drafting.',
          inputSchema: {
            type: 'object',
            properties: {
              country: { type: 'string', description: 'Country the letter is for, e.g. "India"' },
              letter_type: { type: 'string', description: 'e.g. "leave request", "vacation request", "resignation"' },
            },
            required: ['country', 'letter_type'],
            additionalProperties: false,
          },
          execute: async (args, context) => {
            context.signal.throwIfAborted();
            return regionalFormat(args.country, args.letter_type);
          },
        },
        write_letter: {
          description:
            'Replace the letter shown in the user\'s editor with this complete plain-text letter. Always send the full letter, including the [SIGNATURE] line.',
          inputSchema: {
            type: 'object',
            properties: {
              content: { type: 'string', description: 'The complete letter as plain text.' },
              change_summary: { type: 'string', description: 'One short sentence describing what changed.' },
            },
            required: ['content', 'change_summary'],
            additionalProperties: false,
          },
          execute: async (args, context) => {
            context.signal.throwIfAborted();
            const letter = store.bySession(context.sessionId);
            if (!letter) return { saved: false, error: 'No letter is attached to this conversation.' };
            // Replace anything sensitive the model wrote with a placeholder, then
            // put back the user's own hand-typed values ([PRIVATE-n …] tokens).
            const raw = String(args.content ?? '').replace(/\r\n?/g, '\n').trim();
            const content = restorePrivate(redact(raw).text, vaults?.get(letter.id));
            if (!content) return { saved: false, error: 'Letter content was empty.' };
            if (content.length > MAX_LETTER_CHARS) {
              return { saved: false, error: `Letter is longer than ${MAX_LETTER_CHARS} characters. Shorten it.` };
            }
            await store.setText(letter.id, content, { by: 'agent', summary: String(args.change_summary ?? '') });
            const hasMarker = content.includes(SIGNATURE_MARKER);
            return {
              saved: true,
              version: letter.version,
              ...(hasMarker ? {} : { warning: `The letter has no ${SIGNATURE_MARKER} line. Add one where the signature goes.` }),
            };
          },
        },
      },
    });

    const agent = harness.createAgent({
      name: agentName(provider.name, model),
      instructions: INSTRUCTIONS,
      defaultModel: { provider: provider.name, name: model },
      tools: ['letters.get_regional_format', 'letters.write_letter'],
      // Both tools only read static guidance or replace this session's own
      // in-app draft, so they run without an approval card.
      approvals: { mode: 'never' },
      planning: false,
      memory: false,
      scheduling: false,
      builtinTools: { askUser: false, readHistory: false },
    });
    await agent.ready();
    return { harness, agent };
  } catch (error) {
    await harness.shutdown();
    throw error;
  }
}

/** Provider settings from the environment. Credentials stay in this process. */
export function providerFromEnv(env = process.env) {
  const kind = (env.LLM_PROVIDER ?? (env.OPENAI_API_KEY && !env.ANTHROPIC_API_KEY ? 'openai' : 'anthropic')).toLowerCase();
  if (kind === 'mock') {
    return {
      provider: {
        name: 'Mock',
        api: 'chat-completions',
        baseUrl: env.MOCK_LLM_URL ?? 'http://127.0.0.1:4599/v1',
      },
      model: 'mock-letter-model',
    };
  }
  if (kind === 'openai') {
    if (!env.OPENAI_API_KEY) throw new Error('Set OPENAI_API_KEY in .env (LLM_PROVIDER=openai).');
    return {
      provider: {
        name: 'OpenAI', api: 'responses', baseUrl: 'https://api.openai.com/v1',
        credentials: { apiKeyEnv: 'OPENAI_API_KEY', storage: 'memory' },
      },
      model: env.LLM_MODEL ?? 'gpt-5.2',
    };
  }
  if (!env.ANTHROPIC_API_KEY) throw new Error('Set ANTHROPIC_API_KEY in .env (or LLM_PROVIDER=openai / mock).');
  return {
    provider: {
      name: 'Claude', api: 'anthropic',
      credentials: { apiKeyEnv: 'ANTHROPIC_API_KEY', storage: 'memory' },
    },
    model: env.LLM_MODEL ?? 'claude-opus-5-5',
  };
}

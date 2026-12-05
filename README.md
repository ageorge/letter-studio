# Letter Studio

A web app that drafts formal letters (leave and vacation requests, resignations, complaints and more) in the **format of the country they're for**, then lets the user review, edit, chat with the agent for changes, e-sign and download a PDF. The agent loop runs on the [OpenWorker harness](https://openworker.com/docs/sdk/) (`@openworkerai/harness-sdk` 0.1.0-beta.6).

## Run it

```bash
npm install
cp .env.example .env   # add ANTHROPIC_API_KEY (or set LLM_PROVIDER=openai + OPENAI_API_KEY)
npm start              # http://127.0.0.1:4310
```

The default model is `claude-opus-5-5`. Set `LLM_MODEL` to use another one. For Gemini, set `LLM_PROVIDER=gemini` and `GEMINI_API_KEY` (default model `gemini-2.5-flash`). It connects through Google's OpenAI-compatible endpoint.

To try it offline, run the deterministic mock model. It tests the transport, tools and UI, not the writing quality:

```bash
npm run mock-llm          # terminal 1
npm run start:mock        # terminal 2
```

## How it works

| Piece | File |
| --- | --- |
| Express server, NDJSON streaming of agent turns, signing and PDF routes | `server/index.mjs` |
| Harness start-up, agent `letter-writer-v3` (app tools + agent memory) | `server/agent.mjs` |
| App-side copy of the agent's memory, for the Saved details panel | `server/memory-mirror.mjs` |
| Sensitive-data redaction (app layer) and harness guardrails | `server/redact.mjs`, `server/guardrails.mjs` |
| Regional conventions (paper, date format, layout, salutation/closing, tone) | `server/formats.mjs` |
| File-backed letter store (draft, chat, signature, session reference) | `server/store.mjs` |
| PDF rendering with signature placement and a signature-record page | `server/pdf.mjs` |
| Intake form, chat, editable letter, e-sign dialog | `public/` |

1. The intake form requires the **country**. The server picks A4 or US Letter paper from it, and the form previews the format the agent will use.
2. The agent calls `letters.get_regional_format`, then `letters.write_letter` with the complete letter. The tool callback writes into that session's letter only. The browser shows tool activity and the streamed reply.
3. The letter is editable in place. Manual edits are saved and sent with each chat message, and the agent is told to keep them.
4. **E-sign**: the user draws or types a signature, gives their name and agrees to sign electronically. The server records the time and a SHA-256 fingerprint of the exact text. Any later change voids the signature.
5. **Download PDF** puts the signature on the letter's `[SIGNATURE]` line and adds a signature-record page. Scripts the built-in PDF font can't draw (e.g. Japanese, Hindi) fall back to the browser's print → Save as PDF.

Conversations are durable harness sessions (`.data/harness`). After a restart the server resumes them from the stored session reference.

## Memory: the agent remembers you between letters

The agent uses OpenWorker agent memory (`memory: true`) with one `memoryScope` shared by every letter. Each letter is its own session, so this shared scope is what carries details from one letter to the next.

- At the start of each new letter the agent calls `memory_search` and fills in your saved name, role, organisation, employee ID, address and regular recipients. You can leave those form fields blank.
- After drafting, it saves stable details you gave (a "Sender profile" entry and one entry per regular recipient) and updates entries instead of duplicating them. One-off details, placeholders and bank or ID numbers are never saved, and the harness guardrails also check `memory_remember` / `memory_update` arguments.
- The start page shows a **Saved details** panel with **Forget** and **Forget all**. The SDK has no direct memory API, so the server keeps a display copy (`.data/memory.json`) built from the agent's memory tool events. Forgetting runs a short agent turn that calls `memory_forget`, so the harness remains the source of truth.
- Memory is stored in the harness state (`.data/harness`) and survives restarts. The scope defaults to `letter-studio/local-user`; set `MEMORY_SCOPE` to change it. A multi-user deployment must derive the scope from the signed-in user.

## Privacy: sensitive data never reaches the model

Bank details and ID numbers are redacted in two independent layers:

1. **App redaction** (`server/redact.mjs`). Before every turn the server replaces sensitive values in the form fields, chat messages and current letter text with placeholders such as `[Bank account number]`, `[SSN]`, `[Aadhaar number]`, `[PAN]`, `[IFSC code]`, `[IBAN]`, `[Card number]`, `[Routing number]`, `[Sort code]`, `[National Insurance number]`, `[SIN]`, `[Passport number]` and `[PIN]`. Card numbers and IBANs are checksum-validated. Most other identifiers are only redacted next to a label like "account number" or "passport", so dates, phone numbers, postal PIN codes and gas consumer numbers are left alone.
   - Values from the form or chat become placeholders in the generated letter, for the user to fill in.
   - Values the user typed into the letter by hand go to the model as `[PRIVATE-n Label]` tokens. The `write_letter` tool puts the originals back on the server, so they survive agent edits without the model seeing them.
2. **Harness guardrails** (`server/guardrails.mjs`). The OpenWorker harness redacts the same patterns, plus its built-in card and secrets detectors, in the user input, the model's replies and the `write_letter` arguments. This catches anything that slips past layer 1, including numbers the model makes up.

The chat shows a 🔒 note listing what was hidden. Run `npm test` for the redaction unit tests. To see exactly what the model receives, start the mock with `MOCK_LLM_CAPTURE=/path/to/capture.jsonl npm run mock-llm`. The mock writes sensitive numbers into the letter itself when a message contains "leak test", which exercises layer 2.

Pattern matching can miss unusual formats, such as an account number with no label next to it. Treat it as a strong safeguard, not a guarantee.

## Limits

- Single-user local app: it has no login and binds to 127.0.0.1. A shared deployment needs authentication and per-user letter ownership.
- The e-signature is a simple electronic signature with an audit record. It is not a certified or qualified e-signature service (such as DocuSign or eIDAS QES).
- Regional guides are built in for about 20 countries. For other countries the agent applies that country's conventions from its own knowledge.
- The agent definition is immutable. The provider and model are already part of the agent's name, so switching `LLM_MODEL` just creates a new agent. If you change its instructions, tools or memory scope, bump `AGENT_VERSION` (`letter-writer-v3`) in `server/agent.mjs`.

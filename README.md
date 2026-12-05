# Letter Studio

A web app that drafts formal letters (leave and vacation requests, resignations, complaints and more) in the **format of the country they're for**, then lets the user review, edit, chat with the agent for changes, e-sign and download a PDF. The agent loop runs on the [OpenWorker harness](https://openworker.com/docs/sdk/) (`@openworkerai/harness-sdk` 0.1.0-beta.6).

## Run it

```bash
npm install
cp .env.example .env   # add ANTHROPIC_API_KEY (or set LLM_PROVIDER=openai + OPENAI_API_KEY)
npm start              # http://127.0.0.1:4310
```

The default model is `claude-opus-5-5`. Set `LLM_MODEL` to use another one.

To try it offline, run the deterministic mock model. It tests the transport, tools and UI, not the writing quality:

```bash
npm run mock-llm          # terminal 1
npm run start:mock        # terminal 2
```

## How it works

| Piece | File |
| --- | --- |
| Express server, NDJSON streaming of agent turns, signing and PDF routes | `server/index.mjs` |
| Harness start-up, agent `letter-writer-v2`, its two app tools | `server/agent.mjs` |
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
- The agent definition is immutable. The provider and model are already part of the agent's name, so switching `LLM_MODEL` just creates a new agent. If you change its instructions or tools, bump `AGENT_VERSION` (`letter-writer-v2`) in `server/agent.mjs`.

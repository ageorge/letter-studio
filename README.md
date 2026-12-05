# Letter Studio

**Write the right letter for the right country.** Describe your situation in plain words, say which country the letter is for, and Letter Studio drafts it in the format people there expect. Then you review it, edit it, ask for changes, sign it and download a PDF.

A leave application for an office in India and a PTO request for a company in the US are different letters: different layout, date format, salutation, sign-off and even paper size. Letter Studio knows the difference.

![A leave request for India, drafted in Indian formal-letter format, next to the chat with the agent](docs/screenshots/02-india-leave-letter.png)

## What you can do

### Describe it once, get the right format

Pick the country and the type of letter (leave, vacation, sick leave, resignation, work from home, complaint, cover letter and more), then describe what you need. Before you start, Letter Studio tells you which conventions it will follow for that country.

![The new-letter form, showing the India format preview](docs/screenshots/01-describe-your-letter.png)

The same request produces a different letter for each country:

| India | United States |
| --- | --- |
| "To," the recipient, a **Subject:** line, "Respected Sir/Madam,", "Thanking you, Yours sincerely" | Block format: your address, the date, the recipient, "RE:", "Dear Ms. Lee:", "Sincerely," |
| Dates as 22/12/2026 or 22 December 2026 | Dates as December 22, 2026 |
| A4 paper, British spelling | US Letter paper, American spelling |

![A PTO request in US business-letter format](docs/screenshots/06-us-pto-letter.png)

Built-in guides cover India, the United States, the United Kingdom, Canada, Australia, New Zealand, Ireland, Singapore, the UAE, Germany, France, Japan, the Philippines, Nigeria, South Africa and Pakistan. For any other country, the agent applies that country's standard conventions.

### Review, edit and refine

The draft appears on a page you can click into and edit directly. To change something bigger, ask in the chat: "make it more formal", "address it to my manager Rahul", "make it shorter". Your own edits are kept when the agent makes changes.

### Your details are remembered

Letter Studio remembers your name, role, organisation, employee ID and regular recipients from earlier letters, so you don't type them again. You can see everything it remembers, and forget any of it, on the start page.

![The Saved details panel, with the name field left blank because it will be filled in automatically](docs/screenshots/03-saved-details.png)

### Sensitive numbers stay private

Bank account numbers, card numbers, SSNs, Aadhaar and PAN numbers, passport numbers and similar IDs are replaced with placeholders like `[Bank account number]` before the AI sees anything. They're never saved to memory. The chat tells you what was hidden, and you can type the real values into the finished letter yourself.

### Sign it electronically

Draw your signature or type it. Your name, the time and a fingerprint of the exact letter text are recorded, and if the letter changes afterwards the signature is removed so it can't be reused on a different letter.

![Signing a letter with a typed signature](docs/screenshots/04-e-sign.png)

![The signed letter, with the signature on the signature line](docs/screenshots/05-signed-letter.png)

### Download, print or copy

**Download PDF** gives you the letter on the right paper size (A4 or US Letter), with your signature in place. Signed letters get a second page with the signature record. You can also print it or copy the text.

## Getting started

You need Node.js 20.6 or later and an API key for Anthropic (Claude), OpenAI or Google (Gemini).

```bash
npm install
cp .env.example .env
```

Open `.env` and set your provider and key, for example `LLM_PROVIDER=gemini` and `GEMINI_API_KEY=…`, or `ANTHROPIC_API_KEY=…` for Claude (the default). Then start the app:

```bash
npm start
```

Open http://127.0.0.1:4310.

To try the interface without an API key, use the built-in demo model. It always writes the same sample letters:

```bash
npm run mock-llm
```
```bash
npm run start:mock
```

## Good to know

- **Runs on your computer.** Letters, signatures and saved details are stored locally in `.data/`. It's built for one person. It has no accounts, so don't put it on a shared server as-is.
- **The e-signature is a simple electronic signature** with a record of who signed and when. It's not a certified e-signature service like DocuSign. Check that your recipient accepts it.
- **Privacy filtering is pattern-based.** It catches the common formats of bank and ID numbers. An unusual format with no label next to it can slip through, so still review what you send.
- **Not legal advice.** For letters with legal or contractual weight, such as a resignation notice period, check your contract or local rules.
- **Non-Latin scripts** (e.g. Japanese or Hindi) can't be drawn by the built-in PDF font. For those letters, Download PDF opens your browser's print dialog, where you can choose "Save as PDF".

## How it's built

Letter Studio is built on the [OpenWorker harness](https://openworker.com/docs/sdk/), which runs the AI agent, its tools, its memory and its privacy guardrails. See [docs/how-it-works.md](docs/how-it-works.md) for the architecture, the agent's tools, how memory and redaction work, and development notes.

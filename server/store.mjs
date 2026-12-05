import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';

export const hashText = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * Small file-backed letter store for a single-user local app. Each letter is
 * one JSON file holding the draft, chat transcript, signature record and the
 * harness session reference used to resume the conversation after a restart.
 */
export class LetterStore {
  #dir;
  #letters = new Map();
  #sessions = new Map();

  constructor(dir) { this.#dir = dir; }

  async load() {
    await mkdir(this.#dir, { recursive: true });
    for (const name of await readdir(this.#dir)) {
      if (!/^[0-9a-f-]{36}\.json$/.test(name)) continue;
      try {
        const letter = JSON.parse(await readFile(path.join(this.#dir, name), 'utf8'));
        this.#letters.set(letter.id, letter);
        if (letter.sessionId) this.#sessions.set(letter.sessionId, letter.id);
      } catch (error) {
        console.warn(`Skipping unreadable letter file ${name}: ${error.message}`);
      }
    }
  }

  async create(fields) {
    const letter = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      text: '',
      version: 0,
      signature: null,
      messages: [],
      sessionId: null,
      sessionRef: null,
      ...fields,
    };
    this.#letters.set(letter.id, letter);
    await this.save(letter);
    return letter;
  }

  get(id) { return this.#letters.get(id); }

  bySession(sessionId) {
    const id = this.#sessions.get(sessionId);
    return id ? this.#letters.get(id) : undefined;
  }

  list() {
    return [...this.#letters.values()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ id, title, country, letterType, updatedAt, signature }) => ({
        id, title, country, letterType, updatedAt, signed: Boolean(signature),
      }));
  }

  async attachSession(id, session) {
    const letter = this.#letters.get(id);
    letter.sessionId = session.id;
    letter.sessionRef = session.reference();
    this.#sessions.set(session.id, id);
    await this.save(letter);
  }

  /** Replace the draft. A change to signed text voids the signature. */
  async setText(id, text, { by, summary } = {}) {
    const letter = this.#letters.get(id);
    if (!letter || text === letter.text) return letter;
    letter.text = text;
    letter.version += 1;
    letter.lastChange = { by, summary: summary ?? null, at: new Date().toISOString() };
    if (letter.signature && letter.signature.documentHash !== hashText(text)) {
      letter.signature = null;
      letter.signatureVoided = { at: new Date().toISOString(), by };
    }
    await this.save(letter);
    return letter;
  }

  async addMessage(id, message) {
    const letter = this.#letters.get(id);
    letter.messages.push({ ...message, at: new Date().toISOString() });
    if (letter.messages.length > 200) letter.messages.splice(0, letter.messages.length - 200);
    await this.save(letter);
  }

  async setSignature(id, signature) {
    const letter = this.#letters.get(id);
    letter.signature = signature;
    letter.signatureVoided = null;
    await this.save(letter);
    return letter;
  }

  async save(letter) {
    letter.updatedAt = new Date().toISOString();
    const file = path.join(this.#dir, `${letter.id}.json`);
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(letter, null, 2));
    await rename(tmp, file);
  }
}

/** Public view of a letter (no harness session reference). */
export function publicLetter(letter) {
  const { sessionRef, sessionId, ...rest } = letter;
  return rest;
}

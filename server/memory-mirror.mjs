import { readFile, rename, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * App-side copy of the agent's memory bank, for display only.
 *
 * Agent memory lives in the OpenWorker harness and only the agent can change
 * it (memory_remember / memory_update / memory_forget). The SDK exposes no
 * direct read API, so the server rebuilds this mirror from the memory tool
 * events it observes. The harness stays the source of truth: forgetting is
 * done by asking the agent to call memory_forget (see index.mjs).
 */
export class MemoryMirror {
  #file;
  #entries = new Map(); // id -> { id, revision, summary, content, updatedAt }

  constructor(file) { this.#file = file; }

  async load() {
    await mkdir(path.dirname(this.#file), { recursive: true });
    try {
      for (const e of JSON.parse(await readFile(this.#file, 'utf8'))) this.#entries.set(e.id, e);
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn(`Could not read memory mirror: ${error.message}`);
    }
  }

  list() {
    return [...this.#entries.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id) { return this.#entries.get(id); }

  /** Record a memory entry from a tool result ({ id, revision, summary, content|excerpt }). */
  async upsert(memory, { partial = false } = {}) {
    if (!memory?.id) return;
    const existing = this.#entries.get(memory.id);
    // Search results carry excerpts only; never let them overwrite full content.
    if (partial && existing && existing.revision >= (memory.revision ?? 0)) return;
    this.#entries.set(memory.id, {
      id: memory.id,
      revision: memory.revision ?? existing?.revision ?? 1,
      summary: memory.summary ?? existing?.summary ?? '',
      content: (partial ? existing?.content : null) ?? memory.content ?? memory.excerpt ?? '',
      updatedAt: memory.updated_at ?? Math.floor(Date.now() / 1000),
    });
    await this.save();
  }

  async remove(id) {
    if (this.#entries.delete(id)) await this.save();
  }

  /**
   * Apply one finished memory tool call. Returns a UI event or null.
   * `name` is the tool name, `args` its arguments (from tool_started),
   * `result` the tool result (from tool_finished).
   */
  async apply(name, args, result) {
    const tool = String(name ?? '').split(/__|\./).pop();
    if ((tool === 'memory_remember' || tool === 'memory_update') && result?.memory) {
      await this.upsert(result.memory);
      return { type: 'memory', action: tool === 'memory_remember' ? 'saved' : 'updated', summary: result.memory.summary };
    }
    if (tool === 'memory_forget' && args?.id && !result?.error) {
      const summary = this.#entries.get(args.id)?.summary;
      await this.remove(args.id);
      return { type: 'memory', action: 'forgotten', summary };
    }
    if ((tool === 'memory_search' || tool === 'memory_read') && result) {
      const found = result.memories ?? (result.memory ? [result.memory] : []);
      for (const m of found) await this.upsert(m, { partial: tool === 'memory_search' });
      if (tool === 'memory_search') return { type: 'memory', action: 'recalled', count: found.length };
    }
    return null;
  }

  async save() {
    const tmp = `${this.#file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(this.list(), null, 2));
    await rename(tmp, this.#file);
  }
}

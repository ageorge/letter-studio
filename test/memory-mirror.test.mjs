import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MemoryMirror } from '../server/memory-mirror.mjs';

test('mirrors remember, search, update and forget results', async () => {
  const file = path.join(await mkdtemp(path.join(tmpdir(), 'mirror-')), 'memory.json');
  const m = new MemoryMirror(file);
  await m.load();

  const saved = await m.apply('memory_remember', { summary: 'Sender profile', content: 'Name: Anu' },
    { memory: { id: 'm1', revision: 1, summary: 'Sender profile', content: 'Name: Anu; Role: Analyst', updated_at: 10 } });
  assert.deepEqual(saved, { type: 'memory', action: 'saved', summary: 'Sender profile' });

  // Search excerpts never overwrite full content.
  await m.apply('memory_search', { query: '' }, { memories: [{ id: 'm1', revision: 1, summary: 'Sender profile', excerpt: 'Name: A…' }] });
  assert.equal(m.get('m1').content, 'Name: Anu; Role: Analyst');

  await m.apply('memory_update', {}, { memory: { id: 'm1', revision: 2, summary: 'Sender profile', content: 'Name: Anu Raj', updated_at: 11 } });
  assert.equal(m.get('m1').revision, 2);
  assert.equal(JSON.parse(await readFile(file, 'utf8'))[0].content, 'Name: Anu Raj');

  const gone = await m.apply('memory_forget', { id: 'm1', expected_revision: 2 }, { forgotten: true });
  assert.equal(gone.action, 'forgotten');
  assert.equal(m.list().length, 0);
});

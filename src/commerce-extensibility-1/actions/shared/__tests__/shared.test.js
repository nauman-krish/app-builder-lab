import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DB_REGION, ensureHistoryIndexes, openDb } from '../db.js';
import { attemptId, customerKey, toCustomerId } from '../keys.js';
import { SECRET, fakeStorage } from '../testing/fake-storage.js';

const AT = '2026-03-04T12:34:56.000Z';

test('attempt IDs are deterministic and depend on customer, time and secret', () => {
  assert.equal(attemptId(SECRET, '42', AT), attemptId(SECRET, '42', AT));
  const ids = [
    attemptId(SECRET, '42', AT), attemptId(SECRET, '43', AT),
    attemptId(SECRET, '42', '2026-03-04T12:34:57.000Z'), attemptId(`${SECRET}x`, '42', AT),
    customerKey(SECRET, '42'),
  ];
  assert.equal(new Set(ids).size, ids.length);
  assert.match(ids[0], /^[0-9a-f]{64}$/);
});

test('customer IDs are normalised so 42 and "42" share a key', () => {
  assert.equal(toCustomerId(42), toCustomerId('42'));
  assert.equal(toCustomerId('042'), null);
});

test('install creates the unique attempt index and the customer lookup index', async () => {
  const storage = fakeStorage();
  await ensureHistoryIndexes(storage.client);
  assert.deepEqual(storage.indexes, [
    [{ attempt_id: 1 }, { unique: true }],
    [{ customer_key: 1, event_at: -1 }, undefined],
  ]);
});

test('an index failure fails the installation step', async () => {
  await assert.rejects(ensureHistoryIndexes(fakeStorage({ failOn: { createIndex: true } }).client));
});

test('every connection uses the region in the manifest', async () => {
  const manifest = await readFile(new URL('../../../../../app.config.yaml', import.meta.url), 'utf8');
  assert.equal(/^\s+region: (\w+)$/m.exec(manifest)?.[1], DB_REGION);
  let options;
  await openDb({}, {
    resolveImsAuthParams: () => ({}),
    getImsAuthProvider: () => ({ getAccessToken: async () => 'token' }),
    initDb: async (value) => { options = value; return { connect: async () => ({}) }; },
  });
  assert.deepEqual(options, { token: 'token', region: DB_REGION });
});

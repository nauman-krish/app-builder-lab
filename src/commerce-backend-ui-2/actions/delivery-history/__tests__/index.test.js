import test from 'node:test';
import assert from 'node:assert/strict';
import { createMain } from '../index.js';
import { getCurrentStatus, putCurrentStatus } from '../../../../commerce-extensibility-1/actions/shared/current-status.js';
import { attemptId, customerKey } from '../../../../commerce-extensibility-1/actions/shared/keys.js';
import { SECRET, fakeStorage } from '../../../../commerce-extensibility-1/actions/shared/testing/fake-storage.js';

const setup = (storage = fakeStorage()) => ({
  storage,
  main: createMain({
    openDb: storage.openDb,
    getCurrentStatus: (key) => getCurrentStatus(key, storage.stateInit),
  }),
});
const request = (params) => ({ CUSTOMER_KEY_SECRET: SECRET, customerId: '42', ...params });

function addAttempt(storage, customerId, eventAt) {
  const attempt_id = attemptId(SECRET, customerId, eventAt + storage.docs.length);
  const doc = {
    _id: attempt_id, attempt_id, customer_key: customerKey(SECRET, customerId), status: 'delivered',
    event_at: eventAt, completed_at: eventAt, capture_id: 'abc', error_category: null, resend_safe: false,
  };
  storage.docs.push(doc);
  return doc;
}

test('no history is a successful empty result', async () => {
  const { main } = setup();
  const response = await main(request());
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { current: null, attempts: [], nextCursor: null });
});

test('returns only this customer, newest first, without internal keys', async () => {
  const { main, storage } = setup();
  addAttempt(storage, '42', '2026-03-01T00:00:00.000Z');
  const newest = addAttempt(storage, '42', '2026-03-03T00:00:00.000Z');
  addAttempt(storage, '7', '2026-03-04T00:00:00.000Z');
  await putCurrentStatus(newest.customer_key, newest, storage.stateInit);
  const { body } = await main(request());
  assert.deepEqual(body.attempts.map((a) => a.event_at), ['2026-03-03T00:00:00.000Z', '2026-03-01T00:00:00.000Z']);
  assert.deepEqual(Object.keys(body.attempts[0]).sort(),
    ['attempt_id', 'capture_id', 'completed_at', 'error_category', 'event_at', 'status']);
  assert.equal(body.current.status, 'delivered');
  assert.ok(!JSON.stringify(body).includes(newest.customer_key));
});

test('cursors walk every attempt once, including equal timestamps', async () => {
  const { main, storage } = setup();
  for (let i = 0; i < 5; i++) addAttempt(storage, '42', '2026-03-01T00:00:00.000Z');
  const seen = [];
  let cursor;
  let pages = 0;
  do {
    const { body } = await main(request({ limit: '2', ...(cursor ? { cursor } : {}) }));
    seen.push(...body.attempts.map((a) => a.attempt_id));
    cursor = body.nextCursor;
    pages++;
  } while (cursor && pages < 10);
  assert.equal(pages, 3);
  assert.equal(new Set(seen).size, 5);
  assert.equal(seen.length, 5);
});

test('rejects non-scalar and malformed input before opening the database', async () => {
  const { main, storage } = setup();
  const cases = [
    [{ customerId: undefined }, 'invalid_customer_id'],
    [{ customerId: { $gt: '' } }, 'invalid_customer_id'],
    [{ customerId: ['42'] }, 'invalid_customer_id'],
    [{ customerId: 'a@example.test' }, 'invalid_customer_id'],
    ...['0', '51', '-1', '1.5', 'all', { $gt: 0 }].map((limit) => [{ limit }, 'invalid_limit']),
    ...['', 'bad', { $ne: null }, Buffer.from('{"$gt":""}').toString('base64url')]
      .map((cursor) => [{ cursor }, 'invalid_cursor']),
  ];
  for (const [params, error] of cases) {
    const response = await main(request(params));
    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.body, { error });
  }
  assert.equal(storage.stats.opened, 0);
});

test('database and State failures are explicit errors, not empty results', async () => {
  for (const operation of ['connect', 'find', 'stateGet']) {
    const { main, storage } = setup(fakeStorage({ failOn: { [operation]: true } }));
    const response = await main(request());
    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, { error: 'history_unavailable' });
    assert.equal(storage.stats.opened, storage.stats.closed);
  }
});

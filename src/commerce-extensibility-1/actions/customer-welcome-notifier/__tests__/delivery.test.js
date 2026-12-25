import test from 'node:test';
import assert from 'node:assert/strict';
import { createMain } from '../index.js';
import { CaptureError, notifyWelcome } from '../webhook-capture-client.js';
import { putCurrentStatus } from '../../shared/current-status.js';
import { SECRET, fakeStorage } from '../../shared/testing/fake-storage.js';

const EMAIL = 'private.person@example.test';
const config = {
  initialize: async () => {},
  byCodeAndLevel: () => 'global',
  getConfigurationByKey: async () => ({ config: { value: 'https://capture.example.test/capture' } }),
};

const event = (overrides = {}, params = {}) => ({
  CUSTOMER_KEY_SECRET: SECRET,
  ...params,
  data: {
    value: {
      entity_id: '42', email: EMAIL, firstname: 'Private',
      created_at: '2026-03-04 12:34:56', updated_at: '2026-03-04 12:34:56', ...overrides,
    },
  },
});

function setup({ storage = fakeStorage(), send } = {}) {
  const sent = [];
  const main = createMain(config, async (...args) => {
    sent.push(args);
    return send ? send(sent.length) : `capture-${sent.length}`;
  }, {
    openDb: storage.openDb,
    putCurrentStatus: (key, attempt) => putCurrentStatus(key, attempt, storage.stateInit),
    now: () => new Date('2026-03-04T12:35:00Z'),
  });
  return { main, sent, storage };
}

test('a new customer is sent once and recorded in history and State', async () => {
  const { main, sent, storage } = setup();
  assert.deepEqual(await main(event()), { statusCode: 200, body: { capture_id: 'capture-1' } });
  assert.equal(sent.length, 1);
  assert.equal(storage.docs.length, 1);
  const [doc] = storage.docs;
  assert.equal(doc.status, 'delivered');
  assert.equal(doc.capture_id, 'capture-1');
  assert.equal(doc.event_at, '2026-03-04T12:34:56.000Z');
  const current = JSON.parse([...storage.state.values()][0]);
  assert.deepEqual(current, {
    attempt_id: doc.attempt_id, status: doc.status, event_at: doc.event_at, completed_at: doc.completed_at,
  });
  assert.equal(storage.stats.opened, storage.stats.closed);
});

test('redelivery neither resends nor stores a second attempt', async () => {
  const { main, sent, storage } = setup();
  await main(event());
  assert.deepEqual(await main(event({ entity_id: 42 })),
    { statusCode: 200, body: { skipped: true, reason: 'already_processed', status: 'delivered' } });
  assert.equal(sent.length, 1);
  assert.equal(storage.docs.length, 1);
  assert.equal(storage.state.size, 1);
});

test('concurrent deliveries send once', async () => {
  const { main, sent, storage } = setup();
  await Promise.all([main(event()), main(event()), main(event())]);
  assert.equal(sent.length, 1);
  assert.equal(storage.docs.length, 1);
});

test('a failure before the email is posted can be resent under the same attempt', async () => {
  const { main, sent, storage } = setup({
    send: (count) => {
      if (count === 1) throw new CaptureError('create_capture_session', null, 'TimeoutError');
      return 'capture-2';
    },
  });
  assert.equal((await main(event())).statusCode, 502);
  assert.equal(storage.docs[0].status, 'failed');
  assert.equal(storage.docs[0].error_category, 'upstream_timeout');
  assert.deepEqual(await main(event()), { statusCode: 200, body: { capture_id: 'capture-2' } });
  assert.equal(sent.length, 2);
  assert.equal(storage.docs.length, 1);
  assert.equal(storage.docs[0].status, 'delivered');
  assert.equal(storage.docs[0].error_category, null);
});

for (const [errorType, category] of [['TimeoutError', 'upstream_timeout'], ['HttpError', 'upstream_rejected']]) {
  test(`${category} while posting the email is recorded and never resent`, async () => {
    const { main, sent, storage } = setup({
      send: () => { throw new CaptureError('update_capture', null, errorType); },
    });
    assert.equal((await main(event())).statusCode, 502);
    assert.equal(storage.docs[0].error_category, category);
    assert.equal((await main(event())).body.status, 'failed');
    assert.equal(sent.length, 1);
  });
}

test('an unavailable database sends nothing and returns an explicit error', async () => {
  for (const operation of ['connect', 'insertOne']) {
    const { main, sent } = setup({ storage: fakeStorage({ failOn: { [operation]: true } }) });
    assert.deepEqual(await main(event()), { statusCode: 500, body: { error: 'delivery_record_failed' } });
    assert.equal(sent.length, 0);
  }
});

test('a lost history write after sending does not cause a resend', async () => {
  const storage = fakeStorage({ failOn: { updateOne: true } });
  const { main, sent } = setup({ storage });
  assert.equal((await main(event())).statusCode, 500);
  storage.failOn.updateOne = false;
  assert.equal((await main(event())).body.status, 'received');
  assert.equal(sent.length, 1);
});

test('a failed State write is repaired from history on redelivery', async () => {
  const storage = fakeStorage({ failOn: { statePut: true } });
  const { main, sent } = setup({ storage });
  assert.equal((await main(event())).statusCode, 500);
  assert.equal(storage.state.size, 0);
  storage.failOn.statePut = false;
  assert.equal((await main(event())).statusCode, 200);
  assert.equal(JSON.parse([...storage.state.values()][0]).status, 'delivered');
  assert.equal(sent.length, 1);
});

test('invalid IDs, invalid timestamps and a missing secret stop before storage', async () => {
  const { main, sent, storage } = setup();
  for (const entity_id of [undefined, 0, -1, 1.5, 'abc', { $gt: 0 }]) {
    assert.equal((await main(event({ entity_id }))).statusCode, 400);
  }
  const badTime = { created_at: 'yesterday', updated_at: 'yesterday' };
  assert.equal((await main(event(badTime))).statusCode, 400);
  for (const CUSTOMER_KEY_SECRET of [undefined, '', 'short']) {
    assert.deepEqual(await main(event({}, { CUSTOMER_KEY_SECRET })),
      { statusCode: 500, body: { error: 'configuration_error' } });
  }
  assert.equal(sent.length, 0);
  assert.equal(storage.stats.opened, 0);
});

test('no personal data, secret or token reaches storage, State or logs', async (t) => {
  const lines = [];
  for (const method of ['log', 'info', 'warn', 'error']) {
    t.mock.method(console, method, (...args) => lines.push(args.join(' ')));
  }
  const storage = fakeStorage();
  const params = event({}, { __ow_headers: { authorization: 'Bearer private-token' } });
  const leakyFetch = async () => { throw new Error(`upstream echoed ${EMAIL}`); };
  for (const send of [
    () => 'capture-1',
    () => { throw new Error(`failed for ${EMAIL}`); },
    () => notifyWelcome(EMAIL, 'time', 'https://capture.example.test/capture', leakyFetch),
  ]) {
    storage.docs.length = 0;
    const { main } = setup({ storage, send });
    await main(params);
    const everything = JSON.stringify([storage.docs, [...storage.state], lines]);
    for (const secret of [EMAIL, 'Private', 'private-token', SECRET, '"42"']) {
      assert.ok(!everything.includes(secret), `leaked ${secret}`);
    }
  }
  assert.ok(lines.length > 0);
});

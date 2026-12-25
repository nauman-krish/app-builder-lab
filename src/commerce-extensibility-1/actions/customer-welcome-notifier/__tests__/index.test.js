import test from 'node:test';
import assert from 'node:assert/strict';
import { createMain as createMainWithStorage } from '../index.js';
import { SECRET, fakeStorage } from '../../shared/testing/fake-storage.js';
import schema from '../../../../commerce-configuration-1/.generated/configuration-schema.json' with { type: 'json' };

const createMain = (config, send) => createMainWithStorage(config, send, {
  openDb: fakeStorage().openDb, putCurrentStatus: async () => {},
});
const created_at = '2026-03-04 12:34:56';
const defaultUrl = 'https://aisenseapi.com/services/v1/webhook_capture';
const customUrl = 'https://capture.example.test/custom/capture';

function event(updated_at = created_at) {
  return { CUSTOMER_KEY_SECRET: SECRET, data: { value: { entity_id: 42, email: 'new@example.test', created_at, updated_at } } };
}

function configWith(value, observed) {
  return {
    initialize: async (options) => { observed.schema = options.schema; },
    byCodeAndLevel: (code, level) => { observed.scope = [code, level]; return { code, level }; },
    getConfigurationByKey: async (key, selector) => {
      observed.key = key;
      observed.selector = selector;
      return { config: value === undefined ? null : { value } };
    },
  };
}

test('configured URL is resolved at global scope and forwarded to notification', async () => {
  const observed = {};
  const sent = [];
  const main = createMain(configWith(customUrl, observed), async (...args) => { sent.push(args); return 'abc'; });
  assert.deepEqual(await main(event()), { statusCode: 200, body: { capture_id: 'abc' } });
  assert.deepEqual(observed.schema, schema);
  assert.equal(observed.key, 'webhook_capture_base_url');
  assert.deepEqual(observed.scope, ['global', 'global']);
  assert.deepEqual(observed.selector, { code: 'global', level: 'global' });
  assert.deepEqual(sent, [['new@example.test', created_at, customUrl]]);
});

test('unset URL falls back to the generated schema default', async () => {
  const observed = {};
  const calls = [];
  const main = createMain(configWith(undefined, observed), async (...args) => { calls.push(args); return 'default-capture'; });
  assert.equal(schema.find((field) => field.name === 'webhook_capture_base_url').default, defaultUrl);
  assert.deepEqual(await main(event()), { statusCode: 200, body: { capture_id: 'default-capture' } });
  assert.deepEqual(calls, [['new@example.test', created_at, defaultUrl]]);
});

test('profile update skips configuration lookup and notification', async () => {
  let calls = 0;
  const main = createMain({ initialize: async () => { calls++; } }, async () => { calls++; });
  assert.deepEqual(await main(event('2026-03-05 12:34:56')),
    { statusCode: 200, body: { skipped: true, reason: 'customer_updated' } });
  assert.equal(calls, 0);
});

test('invalid event is rejected without configuration lookup', async () => {
  let calls = 0;
  const main = createMain({ initialize: async () => { calls++; } });
  assert.deepEqual(await main({ data: { value: { email: 'new@example.test' } } }),
    { statusCode: 400, body: { error: 'invalid_customer_event' } });
  assert.equal(calls, 0);
});

test('configuration lookup failure does not notify and returns configuration_error', async () => {
  let sent = false;
  const main = createMain({
    initialize: async () => {},
    byCodeAndLevel: () => 'global',
    getConfigurationByKey: async () => { throw new Error('storage unavailable'); },
  }, async () => { sent = true; });
  assert.deepEqual(await main(event()), { statusCode: 500, body: { error: 'configuration_error' } });
  assert.equal(sent, false);
});

test('outbound failure returns a non-throwing failure result', async () => {
  const main = createMain(configWith(customUrl, {}), async () => { throw new Error('offline'); });
  assert.deepEqual(await main(event()),
    { statusCode: 502, body: { error: 'welcome_notification_failed' } });
});

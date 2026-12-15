import test from 'node:test';
import assert from 'node:assert/strict';
import { notifyWelcome, CaptureError } from '../webhook-capture-client.js';

const baseUrl = 'https://aisenseapi.com/services/v1/webhook_capture';
const customUrl = 'https://capture.example.test/custom/capture';
const update_url = `${baseUrl}/abc/update`;
const session = (url = update_url) => ({ ok: true, status: 200, json: async () => ({ capture_id: 'abc', update_url: url }) });

test('default URL creates an empty capture then posts event timestamp to update_url', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push([url, options]);
    return calls.length === 1 ? session() : { ok: true, status: 204 };
  };
  assert.equal(await notifyWelcome('new@example.test', '2026-03-04 12:34:56', baseUrl, fetchImpl), 'abc');
  assert.equal(calls[0][0], baseUrl);
  assert.equal(calls[0][1].method, 'POST');
  assert.equal(calls[0][1].body, '');
  assert.equal(calls[1][0], update_url);
  assert.deepEqual(JSON.parse(calls[1][1].body),
    { email: 'new@example.test', created_at: '2026-03-04 12:34:56' });
});

test('configured URL controls both create request and accepted update URL', async () => {
  const calls = [];
  const customUpdate = `${customUrl}/session-1/update`;
  const fetchImpl = async (url, options) => {
    calls.push([url, options]);
    return calls.length === 1 ? session(customUpdate) : { ok: true, status: 204 };
  };
  assert.equal(await notifyWelcome('new@example.test', 'event-time', customUrl, fetchImpl), 'abc');
  assert.deepEqual(calls.map(([url]) => url), [customUrl, customUpdate]);
});

test('create-session HTTP failure prevents the update call', async () => {
  let count = 0;
  await assert.rejects(notifyWelcome('new@example.test', 'timestamp', baseUrl, async () => {
    count++;
    return { ok: false, status: 503 };
  }), (error) => error instanceof CaptureError && error.operation === 'create_capture_session' && error.status === 503);
  assert.equal(count, 1);
});

test('update failure is surfaced without another attempt', async () => {
  let count = 0;
  await assert.rejects(notifyWelcome('new@example.test', 'timestamp', baseUrl, async () => {
    count++;
    return count === 1 ? session() : { ok: false, status: 502 };
  }), (error) => error instanceof CaptureError && error.operation === 'update_capture' && error.status === 502);
  assert.equal(count, 2);
});

test('rejects unsafe update URLs without posting customer data', async () => {
  let count = 0;
  await assert.rejects(notifyWelcome('new@example.test', 'timestamp', customUrl, async () => {
    count++;
    return session('https://other.example/steal');
  }), (error) => error instanceof CaptureError && error.errorType === 'InvalidUpdateUrl');
  assert.equal(count, 1);
});

test('rejects insecure configured URL before any outbound call', async () => {
  let count = 0;
  await assert.rejects(notifyWelcome('new@example.test', 'timestamp', 'http://capture.example.test/custom/capture', async () => {
    count++;
  }), (error) => error instanceof CaptureError && error.errorType === 'InvalidBaseUrl');
  assert.equal(count, 0);
});

import { getCurrentStatus } from '../../../commerce-extensibility-1/actions/shared/current-status.js';
import { openDb } from '../../../commerce-extensibility-1/actions/shared/db.js';
import { listAttempts } from '../../../commerce-extensibility-1/actions/shared/delivery-history.js';
import { customerKey, toCustomerId } from '../../../commerce-extensibility-1/actions/shared/keys.js';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\|([0-9a-f]{64})$/;

const respond = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body,
});

function parseLimit(value) {
  if (value === undefined) return DEFAULT_LIMIT;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (!/^\d{1,2}$/.test(String(value))) return null;
  const limit = Number(value);
  return limit >= 1 && limit <= MAX_LIMIT ? limit : null;
}

function parseCursor(value) {
  const match = typeof value === 'string' && value.length <= 200
    ? CURSOR.exec(Buffer.from(value, 'base64url').toString('utf8'))
    : null;
  return match ? { eventAt: match[1], attemptId: match[2] } : null;
}

const encodeCursor = ({ event_at, attempt_id }) => Buffer.from(`${event_at}|${attempt_id}`).toString('base64url');

/** Read-only. Accepts scalars and builds the database filter itself. */
export function createMain({ openDb: open = openDb, getCurrentStatus: getStatus = getCurrentStatus } = {}) {
  return async function main(params) {
    const customerId = toCustomerId(params.customerId);
    if (!customerId) return respond(400, { error: 'invalid_customer_id' });
    const limit = parseLimit(params.limit);
    if (limit === null) return respond(400, { error: 'invalid_limit' });
    const after = params.cursor === undefined ? null : parseCursor(params.cursor);
    if (params.cursor !== undefined && !after) return respond(400, { error: 'invalid_cursor' });

    let client;
    try {
      const key = customerKey(params.CUSTOMER_KEY_SECRET, customerId);
      client = await open(params);
      const { attempts, hasMore } = await listAttempts(client, { customerKey: key, limit, after });
      const current = await getStatus(key);
      return respond(200, { current, attempts, nextCursor: hasMore ? encodeCursor(attempts.at(-1)) : null });
    } catch (error) {
      // An explicit error, so the page never shows a failure as "no attempts yet".
      console.error(JSON.stringify({
        operation: 'read_delivery_history',
        errorType: error instanceof Error ? error.name : 'StorageError',
      }));
      return respond(500, { error: 'history_unavailable' });
    } finally {
      if (client) await client.close().catch(() => {});
    }
  };
}

export const main = createMain();

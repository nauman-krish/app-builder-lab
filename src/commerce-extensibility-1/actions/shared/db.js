import { getImsAuthProvider, resolveImsAuthParams } from '@adobe/aio-commerce-sdk/auth';
import { init as initDb } from '@adobe/aio-lib-db';

// Must match application.runtimeManifest.database.region in app.config.yaml (a test checks this).
export const DB_REGION = 'amer';
export const HISTORY_COLLECTION = 'welcome-delivery-history';

/**
 * Opens a client with the IMS credentials injected by `include-ims-credentials: true`.
 * The caller must close it.
 * @param {Record<string, unknown>} params
 * @param {{ initDb: Function, getImsAuthProvider: Function, resolveImsAuthParams: Function }} [deps]
 * @returns {Promise<import('@adobe/aio-lib-db').DbClient>}
 */
export async function openDb(params, deps = { initDb, getImsAuthProvider, resolveImsAuthParams }) {
  const token = await deps.getImsAuthProvider(deps.resolveImsAuthParams(params)).getAccessToken();
  const db = await deps.initDb({ token, region: DB_REGION });
  return db.connect();
}

/**
 * Safe to run on every install: creating an existing index is a no-op.
 * @param {{ collection(name: string): { createIndex(spec: any, options?: any): Promise<unknown> } }} client
 */
export async function ensureHistoryIndexes(client) {
  const history = client.collection(HISTORY_COLLECTION);
  await history.createIndex({ attempt_id: 1 }, { unique: true });
  await history.createIndex({ customer_key: 1, event_at: -1 });
}

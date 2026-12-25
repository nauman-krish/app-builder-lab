import { HISTORY_COLLECTION } from './db.js';

/**
 * @typedef {object} Attempt
 * @property {string} attempt_id
 * @property {string} customer_key
 * @property {'received' | 'delivered' | 'failed'} status
 * @property {string} event_at
 * @property {string | null} completed_at
 * @property {string | null} capture_id
 * @property {string | null} error_category
 * @property {boolean} resend_safe  True only when the email was certainly never posted.
 */

function isDuplicateKeyError(error) {
  return error?.code === 11000 || /E11000|duplicate key/i.test(error?.message ?? '');
}

function isNotFoundError(error) {
  return error?.name === 'DbError' && /document not found/i.test(error.message);
}

/**
 * Claims an attempt before anything is sent. Only a claimed attempt may be sent.
 * `_id` repeats the attempt ID so uniqueness holds even before the install step adds the index.
 * @returns {Promise<{ claimed: boolean, attempt: Attempt }>}
 */
export async function claimAttempt(client, { attempt_id, customer_key, event_at }) {
  const history = client.collection(HISTORY_COLLECTION);
  /** @type {Attempt} */
  const attempt = {
    attempt_id,
    customer_key,
    status: 'received',
    event_at,
    completed_at: null,
    capture_id: null,
    error_category: null,
    resend_safe: false,
  };
  try {
    await history.insertOne({ _id: attempt_id, ...attempt });
    return { claimed: true, attempt };
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
  }

  // Atomic, so two concurrent redeliveries cannot both reclaim the attempt.
  try {
    const reclaimed = await history.findOneAndUpdate(
      { attempt_id, status: 'failed', resend_safe: true },
      { $set: { status: 'received', completed_at: null, error_category: null, resend_safe: false } },
    );
    if (reclaimed) return { claimed: true, attempt };
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
  }

  const [existing] = await history.find({ attempt_id }).project({ _id: 0 }).limit(1).toArray();
  if (!existing) throw new Error('ExistingAttemptMissing');
  return { claimed: false, attempt: existing };
}

/** @param {Partial<Attempt>} outcome */
export async function completeAttempt(client, attempt, outcome) {
  await client.collection(HISTORY_COLLECTION).updateOne({ attempt_id: attempt.attempt_id }, { $set: outcome });
  return { ...attempt, ...outcome };
}

/**
 * One page, newest first. Callers pass validated scalars only.
 * @param {{ customerKey: string, limit: number, after: { eventAt: string, attemptId: string } | null }} query
 */
export async function listAttempts(client, { customerKey, limit, after }) {
  const filter = { customer_key: customerKey };
  if (after) {
    filter.$or = [
      { event_at: { $lt: after.eventAt } },
      { event_at: after.eventAt, attempt_id: { $lt: after.attemptId } },
    ];
  }
  const rows = await client
    .collection(HISTORY_COLLECTION)
    .find(filter)
    .sort({ event_at: -1, attempt_id: -1 })
    .project({ _id: 0, attempt_id: 1, status: 1, event_at: 1, completed_at: 1, capture_id: 1, error_category: 1 })
    .limit(limit + 1)
    .toArray();
  return { attempts: rows.slice(0, limit), hasMore: rows.length > limit };
}

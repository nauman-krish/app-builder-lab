import { createHmac } from 'node:crypto';

/**
 * Commerce entity IDs arrive as numbers or numeric strings. Anything else is rejected.
 * @param {unknown} value
 * @returns {string | null}
 */
export function toCustomerId(value) {
  const id = typeof value === 'number' ? String(value) : value;
  return typeof id === 'string' && /^[1-9]\d{0,9}$/.test(id) ? id : null;
}

/**
 * Customer IDs are guessable, so keys are HMACs rather than plain hashes.
 * @param {string} secret
 * @param {string} scope
 * @param {string} value
 */
function key(secret, scope, value) {
  if (typeof secret !== 'string' || secret.length < 32) {
    const error = new Error('CUSTOMER_KEY_SECRET must be at least 32 characters');
    error.name = 'InvalidKeySecret';
    throw error;
  }
  return createHmac('sha256', secret).update(`${scope}:${value}`).digest('hex');
}

/** @param {string} secret @param {string} customerId */
export const customerKey = (secret, customerId) => key(secret, 'customer', customerId);

/** @param {string} secret @param {string} customerId @param {string} eventAt */
export const attemptId = (secret, customerId, eventAt) => key(secret, 'attempt', `${customerId}:${eventAt}`);

import stateLib from '@adobe/aio-lib-state';

const ONE_YEAR_SECONDS = 31536000;
const stateKey = (customerKey) => `welcome-status-${customerKey}`;

/**
 * State holds only the current status per customer. Database Storage holds the history.
 * @param {string} customerKey
 * @param {{ attempt_id: string, status: string, event_at: string, completed_at: string | null }} attempt
 */
export async function putCurrentStatus(customerKey, attempt, init = stateLib.init) {
  const { attempt_id, status, event_at, completed_at } = attempt;
  const state = await init({ region: 'amer' });
  await state.put(stateKey(customerKey), JSON.stringify({ attempt_id, status, event_at, completed_at }), {
    ttl: ONE_YEAR_SECONDS,
  });
}

/** @param {string} customerKey */
export async function getCurrentStatus(customerKey, init = stateLib.init) {
  const state = await init({ region: 'amer' });
  const entry = await state.get(stateKey(customerKey));
  if (!entry?.value) return null;
  const { status, event_at, completed_at } = JSON.parse(entry.value);
  return { status, event_at, completed_at };
}

import { initialize, getConfigurationByKey, byCodeAndLevel } from '@adobe/aio-commerce-lib-config';
import schema from '../../../commerce-configuration-1/.generated/configuration-schema.json' with { type: 'json' };
import { putCurrentStatus } from '../shared/current-status.js';
import { openDb } from '../shared/db.js';
import { claimAttempt, completeAttempt } from '../shared/delivery-history.js';
import { attemptId, customerKey, toCustomerId } from '../shared/keys.js';
import { classifyFailure } from './failure.js';
import { notifyWelcome } from './webhook-capture-client.js';

const BASE_URL_FIELD = schema.find((field) => field.name === 'webhook_capture_base_url');
const COMMERCE_TIMESTAMP = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/;

function logError(operation, error, fallback) {
  console.error(JSON.stringify({ operation, errorType: error instanceof Error ? error.name : fallback }));
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';

// Commerce sends UTC as "YYYY-MM-DD HH:MM:SS". ISO strings sort chronologically.
function toIsoTimestamp(value) {
  const match = COMMERCE_TIMESTAMP.exec(value);
  const date = match ? new Date(`${match[1]}T${match[2]}Z`) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}

function invalidEvent() {
  console.error(JSON.stringify({ operation: 'validate_customer_event', errorType: 'InvalidPayload' }));
  return { statusCode: 400, body: { error: 'invalid_customer_event' } };
}

// Dependencies are injected so tests need no workspace storage.
export function createMain(
  config = { initialize, getConfigurationByKey, byCodeAndLevel },
  send = notifyWelcome,
  { openDb: open = openDb, putCurrentStatus: putStatus = putCurrentStatus, now = () => new Date() } = {},
) {
  return async function main(params) {
    const value = params?.data?.value;
    if (!value || typeof value !== 'object' ||
        !isText(value.email) || !isText(value.created_at) || !isText(value.updated_at)) {
      return invalidEvent();
    }

    if (value.created_at !== value.updated_at) {
      return { statusCode: 200, body: { skipped: true, reason: 'customer_updated' } };
    }

    const customerId = toCustomerId(value.entity_id);
    const eventAt = toIsoTimestamp(value.created_at);
    if (!customerId || !eventAt) return invalidEvent();

    let keys;
    let baseUrl;
    try {
      keys = {
        attempt_id: attemptId(params.CUSTOMER_KEY_SECRET, customerId, eventAt),
        customer_key: customerKey(params.CUSTOMER_KEY_SECRET, customerId),
      };
      await config.initialize({ schema });
      const { config: setting } = await config.getConfigurationByKey(
        'webhook_capture_base_url', config.byCodeAndLevel('global', 'global'),
      );
      baseUrl = setting?.value ?? BASE_URL_FIELD?.default;
      if (!isText(baseUrl)) throw new Error('InvalidCaptureBaseUrl');
    } catch (error) {
      logError('resolve_configuration', error, 'ConfigurationError');
      return { statusCode: 500, body: { error: 'configuration_error' } };
    }

    let client;
    try {
      client = await open(params);
      const { claimed, attempt } = await claimAttempt(client, { ...keys, event_at: eventAt });
      if (!claimed) {
        // Rewriting State repairs it if an earlier delivery failed after the send.
        await putStatus(keys.customer_key, attempt);
        return { statusCode: 200, body: { skipped: true, reason: 'already_processed', status: attempt.status } };
      }

      let outcome;
      try {
        const capture_id = await send(value.email, value.created_at, baseUrl);
        outcome = { status: 'delivered', capture_id };
      } catch (error) {
        outcome = { status: 'failed', ...classifyFailure(error) };
        console.error(JSON.stringify({ operation: 'notify_welcome', errorType: outcome.error_category }));
      }

      const completed = await completeAttempt(client, attempt, { ...outcome, completed_at: now().toISOString() });
      await putStatus(keys.customer_key, completed);

      return outcome.status === 'delivered'
        ? { statusCode: 200, body: { capture_id: outcome.capture_id } }
        : { statusCode: 502, body: { error: 'welcome_notification_failed' } };
    } catch (error) {
      // 500 asks for a retry. The claim stops that retry from sending twice.
      logError('record_delivery', error, 'StorageError');
      return { statusCode: 500, body: { error: 'delivery_record_failed' } };
    } finally {
      if (client) {
        try {
          await client.close();
        } catch (error) {
          logError('close_database', error, 'StorageError');
        }
      }
    }
  };
}

export const main = createMain();

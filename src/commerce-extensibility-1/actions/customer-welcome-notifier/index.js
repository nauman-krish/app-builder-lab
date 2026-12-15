import { initialize, getConfigurationByKey, byCodeAndLevel } from '@adobe/aio-commerce-lib-config';
import schema from '../../../commerce-configuration-1/.generated/configuration-schema.json' with { type: 'json' };
import { notifyWelcome } from './webhook-capture-client.js';

const BASE_URL_FIELD = schema.find((field) => field.name === 'webhook_capture_base_url');

// Inject the config interface for isolated action tests without connecting to workspace storage.
export function createMain(config = { initialize, getConfigurationByKey, byCodeAndLevel }, send = notifyWelcome) {
  return async function main(params) {
    const value = params?.data?.value;
    if (!value || typeof value !== 'object' ||
        typeof value.email !== 'string' || !value.email.trim() ||
        typeof value.created_at !== 'string' || !value.created_at.trim() ||
        typeof value.updated_at !== 'string' || !value.updated_at.trim()) {
      console.error(JSON.stringify({ operation: 'validate_customer_event', errorType: 'InvalidPayload' }));
      return { statusCode: 400, body: { error: 'invalid_customer_event' } };
    }

    if (value.created_at !== value.updated_at) {
      return { statusCode: 200, body: { skipped: true, reason: 'customer_updated' } };
    }

    let baseUrl;
    try {
      await config.initialize({ schema });
      const { config: setting } = await config.getConfigurationByKey(
        'webhook_capture_base_url', config.byCodeAndLevel('global', 'global'),
      );
      baseUrl = setting?.value ?? BASE_URL_FIELD?.default;
      if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
        throw new Error('InvalidCaptureBaseUrl');
      }
    } catch (error) {
      console.error(JSON.stringify({ operation: 'resolve_capture_base_url', errorType: error instanceof Error ? error.name : 'ConfigurationError' }));
      return { statusCode: 500, body: { error: 'configuration_error' } };
    }

    try {
      const capture_id = await send(value.email, value.created_at, baseUrl);
      return { statusCode: 200, body: { capture_id } };
    } catch (error) {
      console.error(JSON.stringify({ operation: 'notify_welcome', errorType: error instanceof Error ? error.name : 'NotificationError' }));
      return { statusCode: 502, body: { error: 'welcome_notification_failed' } };
    }
  };
}

export const main = createMain();

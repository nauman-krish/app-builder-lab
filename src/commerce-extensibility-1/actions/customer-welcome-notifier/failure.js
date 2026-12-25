import { CaptureError } from './webhook-capture-client.js';

const CATEGORIES = {
  InvalidBaseUrl: 'invalid_configuration',
  InvalidResponse: 'invalid_upstream_response',
  InvalidUpdateUrl: 'invalid_upstream_response',
  HttpError: 'upstream_rejected',
  TimeoutError: 'upstream_timeout',
};

/**
 * Maps a send failure to a fixed category, never an upstream message.
 * Resending is safe only when the failure came before the email was posted.
 * @param {unknown} error
 */
export function classifyFailure(error) {
  if (!(error instanceof CaptureError)) return { error_category: 'unknown', resend_safe: false };
  return {
    error_category: CATEGORIES[error.errorType] ?? 'upstream_unreachable',
    resend_safe: error.operation === 'create_capture_session' || error.errorType === 'InvalidUpdateUrl',
  };
}

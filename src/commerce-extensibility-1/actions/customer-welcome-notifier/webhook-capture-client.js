export class CaptureError extends Error {
  constructor(operation, status, errorType) {
    super(`${operation} failed`);
    this.name = 'CaptureError';
    this.operation = operation;
    this.status = status;
    this.errorType = errorType;
  }
}

function reportFailure(operation, status, errorType) {
  console.error(JSON.stringify({ operation, status, errorType }));
  return new CaptureError(operation, status, errorType);
}

async function post(fetchImpl, url, body, operation) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: body === '' ? undefined : { 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    throw reportFailure(operation, null, error instanceof Error ? error.name : 'NetworkError');
  }
  if (!response.ok) {
    throw reportFailure(operation, response.status, 'HttpError');
  }
  return response;
}

export async function notifyWelcome(email, createdAt, baseUrl, fetchImpl = fetch) {
  let endpoint;
  try {
    endpoint = new URL(baseUrl);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
        endpoint.search || endpoint.hash) {
      throw new Error('InvalidEndpoint');
    }
  } catch (error) {
    throw reportFailure('create_capture_session', null, 'InvalidBaseUrl');
  }

  const session = await post(fetchImpl, endpoint.href, '', 'create_capture_session');
  let capture;
  try {
    capture = await session.json();
  } catch (error) {
    throw reportFailure('create_capture_session', session.status, 'InvalidResponse');
  }
  if (!capture || typeof capture.capture_id !== 'string' || !capture.capture_id ||
      typeof capture.update_url !== 'string') {
    throw reportFailure('create_capture_session', session.status, 'InvalidResponse');
  }

  let updateUrl;
  try {
    updateUrl = new URL(capture.update_url);
  } catch (error) {
    throw reportFailure('update_capture', null, 'InvalidUpdateUrl');
  }
  if (updateUrl.origin !== endpoint.origin || updateUrl.protocol !== 'https:' ||
      !updateUrl.pathname.startsWith(`${endpoint.pathname.replace(/\/$/, '')}/`) ||
      updateUrl.username || updateUrl.password) {
    throw reportFailure('update_capture', null, 'InvalidUpdateUrl');
  }

  await post(fetchImpl, updateUrl.href, JSON.stringify({ email, created_at: createdAt }), 'update_capture');
  return capture.capture_id;
}

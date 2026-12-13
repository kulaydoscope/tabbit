export interface ApiErrorPayload {
  error?: string;
  message?: string;
  errorCode?: string;
}

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1']);

/**
 * Resolves an optional external backend base URL (e.g. VITE_API_BASE_URL=https://api.example.com).
 * When unset (unified Node+Express deployment), returns '' so same-origin `/api/*` paths are used.
 * Prevents accidental localhost API URLs when running on a deployed non-localhost origin.
 */
export function getApiBaseUrl(configuredBase?: string): string {
  const envBase =
    typeof import.meta !== 'undefined'
      ? (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL
      : undefined;
  const raw = (configuredBase ?? envBase ?? '').trim();
  if (!raw) return '';

  const normalized = raw.replace(/\/+$/, '');
  try {
    const parsed = new URL(normalized);
    if (
      typeof window !== 'undefined' &&
      !LOCALHOST_HOSTNAMES.has(window.location.hostname) &&
      LOCALHOST_HOSTNAMES.has(parsed.hostname)
    ) {
      // Never route a deployed production site to the visitor's localhost
      return '';
    }
    return normalized;
  } catch {
    return normalized;
  }
}

export function buildApiUrl(pathOrUrl: string, configuredBase?: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const base = getApiBaseUrl(configuredBase);
  const path = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return base ? `${base}${path}` : path;
}

export function resolveApiAssetUrl(assetPath?: string, configuredBase?: string): string | undefined {
  if (!assetPath) return undefined;
  if (/^(https?:|blob:|data:)/i.test(assetPath)) {
    return assetPath;
  }
  return buildApiUrl(assetPath, configuredBase);
}

/**
 * Safely parses a Fetch Response without ever calling response.json() blindly.
 * Validates HTTP status, non-empty body, content-type header, and JSON syntax.
 */
export async function parseSafeJsonResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type') || '';
  const responseText = await response.text();
  const trimmed = responseText.trim();
  const isJsonType = contentType.toLowerCase().includes('application/json');

  let parsedBody: unknown = null;
  let jsonParseError = false;

  if (trimmed && isJsonType) {
    try {
      parsedBody = JSON.parse(trimmed);
    } catch {
      jsonParseError = true;
    }
  }

  if (!response.ok) {
    if (parsedBody && typeof parsedBody === 'object') {
      const errObj = parsedBody as ApiErrorPayload;
      const msg = errObj.error || errObj.message;
      if (typeof msg === 'string' && msg.trim()) {
        throw new Error(msg.trim());
      }
    }

    if (response.status === 405) {
      throw new Error(
        'The transcription API rejected this HTTP method (405 Method Not Allowed). Please ensure the backend server is running and VITE_API_BASE_URL points to it if hosted separately.'
      );
    }
    if (response.status === 413) {
      throw new Error('The audio file is too large. Please upload a file under 50 MB.');
    }
    if (response.status === 429) {
      throw new Error('Too many requests right now. Please wait a moment and try again.');
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new Error(
        'The transcription service timed out or is temporarily busy. Please try again or switch to Local DSP Only.'
      );
    }
    if (!trimmed) {
      throw new Error(
        `Request failed (${response.status}): No response body from the server.`
      );
    }
    if (!isJsonType) {
      throw new Error(
        `Request failed (${response.status}): The server returned an unexpected response format.`
      );
    }
    throw new Error(`Request failed (${response.status}): Something went wrong while processing your song.`);
  }

  if (!trimmed) {
    throw new Error('The server returned an empty response. Please try again.');
  }

  if (!isJsonType) {
    throw new Error('The server returned an unexpected response format.');
  }

  if (jsonParseError || parsedBody === null) {
    throw new Error('The server returned invalid JSON.');
  }

  return parsedBody as T;
}

export async function safeFetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<T> {
  const target = typeof input === 'string' ? buildApiUrl(input) : input;
  const response = await fetch(target, init);
  return parseSafeJsonResponse<T>(response);
}

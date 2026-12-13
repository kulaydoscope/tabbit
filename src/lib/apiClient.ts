export interface ApiErrorPayload {
  error?: string;
  message?: string;
  errorCode?: string;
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
        'The transcription API rejected this HTTP method (405 Method Not Allowed). Please ensure the backend server is running.'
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
  const response = await fetch(input, init);
  return parseSafeJsonResponse<T>(response);
}

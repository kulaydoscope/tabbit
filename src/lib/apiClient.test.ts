import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSafeJsonResponse } from './apiClient';
import { fetchYouTubeMetadata, YouTubeError } from '../../server/youtube';

function makeResponse(
  body: string,
  init: { status?: number; contentType?: string | null } = {}
): Response {
  const headers = new Headers();
  if (init.contentType !== null) {
    headers.set('content-type', init.contentType ?? 'application/json; charset=utf-8');
  }
  return new Response(body, {
    status: init.status ?? 200,
    headers,
  });
}

test('parseSafeJsonResponse parses valid JSON response cleanly', async () => {
  const res = makeResponse(JSON.stringify({ ok: true, count: 3 }), { status: 200 });
  const data = await parseSafeJsonResponse<{ ok: boolean; count: number }>(res);
  assert.equal(data.ok, true);
  assert.equal(data.count, 3);
});

test('parseSafeJsonResponse rejects empty 200 responses with friendly message', async () => {
  const res = makeResponse('', { status: 200 });
  await assert.rejects(() => parseSafeJsonResponse(res), /empty response/i);

  const wsRes = makeResponse('   \n  ', { status: 200 });
  await assert.rejects(() => parseSafeJsonResponse(wsRes), /empty response/i);
});

test('parseSafeJsonResponse rejects invalid JSON safely without throwing SyntaxError', async () => {
  const res = makeResponse('{"broken": true', { status: 200 });
  await assert.rejects(() => parseSafeJsonResponse(res), /invalid json/i);
});

test('parseSafeJsonResponse rejects unexpected non-JSON content types (e.g. HTML fallback)', async () => {
  const res = makeResponse('<!doctype html><html><body>Error</body></html>', {
    status: 200,
    contentType: 'text/html; charset=utf-8',
  });
  await assert.rejects(() => parseSafeJsonResponse(res), /unexpected response format/i);
});

test('parseSafeJsonResponse extracts structured backend error and handles status fallbacks', async () => {
  const unavailable = makeResponse(
    JSON.stringify({ error: 'This video is unavailable or restricted.', errorCode: 'VIDEO_UNAVAILABLE' }),
    { status: 404 }
  );
  await assert.rejects(
    () => parseSafeJsonResponse(unavailable),
    (err: Error) => err.message === 'This video is unavailable or restricted.'
  );

  const empty500 = makeResponse('', { status: 500 });
  await assert.rejects(() => parseSafeJsonResponse(empty500), /No response body/i);

  const gateway502 = makeResponse('<html>Bad Gateway</html>', {
    status: 502,
    contentType: 'text/html',
  });
  await assert.rejects(() => parseSafeJsonResponse(gateway502), /timed out or is temporarily busy/i);

  const rateLimit429 = makeResponse('', { status: 429 });
  await assert.rejects(() => parseSafeJsonResponse(rateLimit429), /Too many requests/i);

  const tooLarge413 = makeResponse('', { status: 413 });
  await assert.rejects(() => parseSafeJsonResponse(tooLarge413), /too large/i);
});

test('fetchYouTubeMetadata rejects empty and invalid YouTube URLs with structured YouTubeError', async () => {
  await assert.rejects(
    () => fetchYouTubeMetadata(''),
    (err: unknown) => err instanceof YouTubeError && err.statusCode === 400 && err.errorCode === 'INVALID_URL'
  );

  await assert.rejects(
    () => fetchYouTubeMetadata('https://notyoutube.com/watch?v=12345'),
    (err: unknown) => err instanceof YouTubeError && err.statusCode === 400 && err.errorCode === 'INVALID_URL'
  );
});

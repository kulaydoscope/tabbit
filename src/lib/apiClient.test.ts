import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { buildApiUrl, parseSafeJsonResponse, resolveApiAssetUrl } from './apiClient.ts';
import { fetchYouTubeMetadata, YouTubeError } from '../../server/youtube.ts';
import { createApiApp } from '../../server.ts';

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

test('parseSafeJsonResponse extracts structured backend error and handles status fallbacks including 405', async () => {
  const unavailable = makeResponse(
    JSON.stringify({ error: 'This video is unavailable or restricted.', errorCode: 'VIDEO_UNAVAILABLE' }),
    { status: 404 }
  );
  await assert.rejects(
    () => parseSafeJsonResponse(unavailable),
    (err: Error) => err.message === 'This video is unavailable or restricted.'
  );

  const empty405 = makeResponse('', { status: 405 });
  await assert.rejects(() => parseSafeJsonResponse(empty405), /405 Method Not Allowed/i);

  const json405 = makeResponse(
    JSON.stringify({
      error: 'Method GET is not allowed for /api/youtube/transcribe. Supported methods: POST.',
      errorCode: 'METHOD_NOT_ALLOWED',
    }),
    { status: 405 }
  );
  await assert.rejects(() => parseSafeJsonResponse(json405), /Supported methods: POST/i);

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

test('Express API server handles POST/GET routes, OPTIONS preflight, and 405 Allow headers', async () => {
  const app = createApiApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Unsupported GET on POST-only /api/youtube/transcribe -> 405 + Allow: POST, OPTIONS
    const getYtRes = await fetch(`${baseUrl}/api/youtube/transcribe`);
    assert.equal(getYtRes.status, 405);
    assert.equal(getYtRes.headers.get('allow'), 'POST, OPTIONS');
    const getYtBody = (await getYtRes.json()) as { errorCode: string; allowedMethods: string[] };
    assert.equal(getYtBody.errorCode, 'METHOD_NOT_ALLOWED');
    assert.deepEqual(getYtBody.allowedMethods, ['POST']);

    // Unsupported POST on GET-only /api/demos -> 405 + Allow: GET, HEAD, OPTIONS
    const postDemosRes = await fetch(`${baseUrl}/api/demos`, { method: 'POST' });
    assert.equal(postDemosRes.status, 405);
    assert.equal(postDemosRes.headers.get('allow'), 'GET, HEAD, OPTIONS');

    // Unsupported GET on POST-only /api/audio/upload -> 405 + Allow: POST, OPTIONS
    const getUploadRes = await fetch(`${baseUrl}/api/audio/upload`);
    assert.equal(getUploadRes.status, 405);
    assert.equal(getUploadRes.headers.get('allow'), 'POST, OPTIONS');

    // CORS preflight OPTIONS -> 204
    const optionsRes = await fetch(`${baseUrl}/api/youtube/transcribe`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://example.com',
        'Access-Control-Request-Method': 'POST',
      },
    });
    assert.equal(optionsRes.status, 204);
    assert.equal(optionsRes.headers.get('access-control-allow-origin'), 'https://example.com');
    assert.ok(optionsRes.headers.get('access-control-allow-methods')?.includes('POST'));

    // Valid POST /api/youtube/transcribe with invalid URL -> structured 400 JSON
    const badUrlRes = await fetch(`${baseUrl}/api/youtube/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/not-yt' }),
    });
    assert.equal(badUrlRes.status, 400);
    const badUrlJson = (await badUrlRes.json()) as { errorCode: string };
    assert.equal(badUrlJson.errorCode, 'INVALID_URL');

    // Demo transcription + Range audio streaming (206 Partial Content + CORS expose headers)
    const demoRes = await fetch(`${baseUrl}/api/demos/midnight-fingerstyle/transcribe`, {
      method: 'POST',
    });
    assert.equal(demoRes.status, 200);
    const demoJson = (await demoRes.json()) as { transcription: { audioUrl: string } };
    assert.ok(demoJson.transcription.audioUrl.startsWith('/api/audio/stream/'));

    const streamRes = await fetch(`${baseUrl}${demoJson.transcription.audioUrl}`, {
      headers: { Range: 'bytes=0-1023' },
    });
    assert.equal(streamRes.status, 206);
    assert.equal(streamRes.headers.get('accept-ranges'), 'bytes');
    assert.ok(streamRes.headers.get('access-control-expose-headers')?.includes('Content-Range'));
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('buildApiUrl and resolveApiAssetUrl resolve relative paths cleanly for unified and split hosting', () => {
  assert.equal(buildApiUrl('/api/youtube/transcribe', ''), '/api/youtube/transcribe');
  assert.equal(
    buildApiUrl('/api/youtube/transcribe', 'https://tabbit-api.example.com/'),
    'https://tabbit-api.example.com/api/youtube/transcribe'
  );
  assert.equal(
    resolveApiAssetUrl('/api/audio/stream/demo.wav', 'https://tabbit-api.example.com/'),
    'https://tabbit-api.example.com/api/audio/stream/demo.wav'
  );
  assert.equal(
    resolveApiAssetUrl('https://cdn.example.com/song.mp3', 'https://tabbit-api.example.com/'),
    'https://cdn.example.com/song.mp3'
  );
  assert.equal(resolveApiAssetUrl(undefined, 'https://tabbit-api.example.com/'), undefined);
});

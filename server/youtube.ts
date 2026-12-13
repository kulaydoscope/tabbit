import fs from 'fs';
import path from 'path';
import { chooseFormat, Ytdl } from '@distube/ytdl-core';
import { getYouTubeThumbnailUrl, parseYouTubeUrl } from '../src/lib/youtube.ts';
import type { YouTubeMetadata } from '../src/types/music.ts';

interface OEmbedResponse {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
}

export class YouTubeError extends Error {
  statusCode: number;
  errorCode: string;

  constructor(message: string, statusCode = 400, errorCode = 'YOUTUBE_ERROR') {
    super(message);
    this.name = 'YouTubeError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}

const ytdlClient = new Ytdl({ timeoutMs: 5000 });

export async function fetchYouTubeMetadata(rawUrl: string): Promise<YouTubeMetadata> {
  const parsed = parseYouTubeUrl(rawUrl);
  if (!parsed.valid || !parsed.videoId || !parsed.canonicalUrl) {
    throw new YouTubeError(
      'Please enter a valid YouTube link (e.g. youtube.com/watch?v=... or youtu.be/...).',
      400,
      'INVALID_URL'
    );
  }

  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}&format=json`;
  let resp: Response;
  try {
    resp = await fetch(oembedUrl, {
      headers: { 'User-Agent': 'Tabbit/1.0' },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new YouTubeError(
      'Unable to retrieve song information. Please try again.',
      502,
      'METADATA_NETWORK_ERROR'
    );
  }

  const contentType = resp.headers.get('content-type') || '';
  const bodyText = await resp.text();

  if (!resp.ok) {
    if (resp.status === 429) {
      throw new YouTubeError(
        'YouTube is temporarily rate-limiting requests. Please try again in a moment.',
        429,
        'RATE_LIMITED'
      );
    }
    if (resp.status === 404 || resp.status === 401 || resp.status === 403 || resp.status === 400) {
      throw new YouTubeError(
        'This video is unavailable or restricted.',
        404,
        'VIDEO_UNAVAILABLE'
      );
    }
    throw new YouTubeError(
      'Unable to retrieve song information. Please try again.',
      502,
      'METADATA_FAILED'
    );
  }

  if (!bodyText.trim() || !contentType.toLowerCase().includes('application/json')) {
    throw new YouTubeError(
      'Unable to retrieve song information. Please try again.',
      502,
      'INVALID_METADATA_RESPONSE'
    );
  }

  let data: OEmbedResponse;
  try {
    data = JSON.parse(bodyText) as OEmbedResponse;
  } catch {
    throw new YouTubeError(
      'Unable to retrieve song information. Please try again.',
      502,
      'INVALID_METADATA_JSON'
    );
  }

  return {
    videoId: parsed.videoId,
    url: parsed.canonicalUrl,
    title: data.title || `YouTube Video (${parsed.videoId})`,
    author: data.author_name || 'YouTube Creator',
    thumbnailUrl: data.thumbnail_url || getYouTubeThumbnailUrl(parsed.videoId),
    audioAvailable: false,
  };
}

/**
 * Attempts direct YouTube audio stream download with a strict bounded timeout.
 * If YouTube restricts stream access (bot check / 403 / cipher lock / private), fails gracefully
 * so the caller can honestly request an audio file upload instead.
 */
export async function tryDownloadYouTubeAudio(
  canonicalUrl: string,
  destDir: string,
  fileId: string
): Promise<{ ok: true; filePath: string; durationSec?: number } | { ok: false; reason: string }> {
  try {
    const info = await Promise.race([
      ytdlClient.getInfo(canonicalUrl, {
        signal: AbortSignal.timeout(4500),
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Audio stream access timed out')), 4500)
      ),
    ]);

    const videoDetails = info.videoDetails as (typeof info.videoDetails & { isPrivate?: boolean }) | undefined;
    if (videoDetails?.isPrivate) {
      return {
        ok: false,
        reason: 'This video is private or restricted. You can upload an audio file instead.',
      };
    }

    const format = chooseFormat(info.formats, {
      filter: [{ hasAudio: true, hasVideo: false }, { hasAudio: true }],
      quality: 'highestaudio',
    });

    if (!format || !format.url) {
      return {
        ok: false,
        reason: "We couldn't access the song audio. You can upload an audio file instead.",
      };
    }

    const ext = format.container || 'webm';
    const outPath = path.join(destDir, `${fileId}.${ext}`);

    await new Promise<void>((resolve, reject) => {
      const stream = ytdlClient.download(info, { format });
      const writeStream = fs.createWriteStream(outPath);
      const timer = setTimeout(() => {
        stream.destroy();
        writeStream.destroy();
        reject(new Error('Audio download timed out'));
      }, 12000);

      stream.on('error', (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      });
      writeStream.on('error', (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      });
      writeStream.on('finish', () => {
        clearTimeout(timer);
        resolve();
      });
      stream.pipe(writeStream);
    });

    const stat = fs.statSync(outPath);
    if (stat.size < 4096) {
      fs.unlinkSync(outPath);
      return {
        ok: false,
        reason: "We couldn't access the song audio. You can upload an audio file instead.",
      };
    }

    const durationSec = info.videoDetails?.lengthSeconds
      ? Number(info.videoDetails.lengthSeconds)
      : undefined;

    return { ok: true, filePath: outPath, durationSec };
  } catch {
    return {
      ok: false,
      reason: "We couldn't access the song audio. You can upload an audio file instead.",
    };
  }
}

import fs from 'fs';
import path from 'path';
import { chooseFormat, Ytdl } from '@distube/ytdl-core';
import { getYouTubeThumbnailUrl, parseYouTubeUrl } from '../src/lib/youtube';
import type { YouTubeMetadata } from '../src/types/music';

interface OEmbedResponse {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
}

const ytdlClient = new Ytdl({ timeoutMs: 7000 });

export async function fetchYouTubeMetadata(rawUrl: string): Promise<YouTubeMetadata> {
  const parsed = parseYouTubeUrl(rawUrl);
  if (!parsed.valid || !parsed.videoId || !parsed.canonicalUrl) {
    throw new Error('Please enter a valid YouTube link (e.g. youtube.com/watch?v=... or youtu.be/...).');
  }

  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}&format=json`;
  const resp = await fetch(oembedUrl, {
    headers: { 'User-Agent': 'Tabbit/1.0' },
  });

  if (!resp.ok) {
    if (resp.status === 404 || resp.status === 401 || resp.status === 403) {
      throw new Error('YouTube video not found or embedding is restricted by the uploader.');
    }
    throw new Error(`Could not retrieve YouTube video metadata (HTTP ${resp.status}).`);
  }

  const data = (await resp.json()) as OEmbedResponse;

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
 * If YouTube restricts stream access (bot check / 403 / cipher lock), fails gracefully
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
        setTimeout(() => reject(new Error('YouTube audio stream access restricted or timed out')), 4500)
      ),
    ]);

    const format = chooseFormat(info.formats, {
      filter: [{ hasAudio: true, hasVideo: false }, { hasAudio: true }],
      quality: 'highestaudio',
    });

    if (!format || !format.url) {
      return {
        ok: false,
        reason: 'No direct audio-only stream was exposed by YouTube for this video.',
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
      }, 15000);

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
        reason: 'Downloaded YouTube audio stream was empty or blocked.',
      };
    }

    const durationSec = info.videoDetails?.lengthSeconds
      ? Number(info.videoDetails.lengthSeconds)
      : undefined;

    return { ok: true, filePath: outPath, durationSec };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      reason: `Direct YouTube audio extraction is unavailable due to platform restrictions (${msg}). Please upload the audio file (MP3, WAV, M4A) to transcribe this track accurately.`,
    };
  }
}

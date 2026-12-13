import 'dotenv/config';
import { execFile } from 'child_process';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { buildDemoTrackData, DEMO_TRACKS } from './server/audio/demoTracks.ts';
import { extractDspSummary, runLocalDspTranscription } from './server/audio/dsp.ts';
import { transcribeAudioWithGemini } from './server/audio/geminiTranscriber.ts';
import { fetchYouTubeMetadata, tryDownloadYouTubeAudio, YouTubeError } from './server/youtube.ts';

const execFileAsync = promisify(execFile);

const AUDIO_DIR = path.join(os.tmpdir(), 'tabbit_audio');
fs.mkdirSync(AUDIO_DIR, { recursive: true });

const upload = multer({
  dest: AUDIO_DIR,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB max audio file
  },
});

async function transcodeForPlaybackAndAnalysis(
  inputPath: string,
  fileId: string
): Promise<{ playbackFile: string; wavPath: string; aiMp3Path: string }> {
  const playbackFile = `${fileId}.mp3`;
  const playbackPath = path.join(AUDIO_DIR, playbackFile);
  const wavPath = path.join(AUDIO_DIR, `${fileId}-analysis.wav`);
  const aiMp3Path = path.join(AUDIO_DIR, `${fileId}-ai.mp3`);

  // 1. High-quality stereo MP3 for browser audio player & seeking (bounded to 5 min)
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-acodec',
      'libmp3lame',
      '-b:a',
      '192k',
      '-t',
      '300',
      playbackPath,
    ],
    { timeout: 30000 }
  );

  // 2. Mono 22050Hz 16-bit PCM WAV for DSP onset/BPM/YIN/chromagram analysis
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '22050',
      '-sample_fmt',
      's16',
      '-t',
      '180',
      wavPath,
    ],
    { timeout: 30000 }
  );

  // 3. Compact mono 16kHz MP3 for Gemini multimodal audio analysis
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-b:a',
      '48k',
      '-t',
      '180',
      aiMp3Path,
    ],
    { timeout: 30000 }
  );

  return { playbackFile, wavPath, aiMp3Path };
}

async function runTranscriptionPipeline(params: {
  inputPath: string;
  fileId: string;
  title: string;
  artist: string;
  sourceType: 'youtube' | 'upload' | 'demo';
  sourceUrl?: string;
  thumbnailUrl?: string;
  mode?: 'ai' | 'dsp';
}) {
  const { playbackFile, wavPath, aiMp3Path } = await transcodeForPlaybackAndAnalysis(
    params.inputPath,
    params.fileId
  );

  const audioUrl = `/api/audio/stream/${playbackFile}`;
  const wavBuffer = fs.readFileSync(wavPath);
  const dsp = extractDspSummary(wavBuffer);

  // Clean up temporary analysis files after reading
  const cleanup = () => {
    for (const p of [wavPath, aiMp3Path]) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
  };

  if (params.mode === 'dsp') {
    const result = runLocalDspTranscription({
      wavBuffer,
      title: params.title,
      artist: params.artist,
      sourceType: params.sourceType,
      sourceUrl: params.sourceUrl,
      thumbnailUrl: params.thumbnailUrl,
      audioUrl,
    });
    cleanup();
    return result;
  }

  try {
    const aiBuffer = fs.readFileSync(aiMp3Path);
    const result = await transcribeAudioWithGemini({
      audioBuffer: aiBuffer,
      mimeType: 'audio/mp3',
      title: params.title,
      artist: params.artist,
      durationSec: dsp.durationSec,
      dspEstimatedBpm: dsp.estimatedBpm,
      dspOnsetCount: dsp.onsets.length,
      sourceType: params.sourceType,
      sourceUrl: params.sourceUrl,
      thumbnailUrl: params.thumbnailUrl,
      audioUrl,
    });
    cleanup();
    return result;
  } catch (err) {
    cleanup();
    throw err;
  }
}

function methodNotAllowed(allowedMethods: string[]) {
  const allowHeader = Array.from(new Set([...allowedMethods, 'OPTIONS'])).join(', ');
  return (req: express.Request, res: express.Response) => {
    res.setHeader('Allow', allowHeader);
    res.status(405).json({
      error: `Method ${req.method} is not allowed for ${req.path}. Supported methods: ${allowedMethods.join(', ')}.`,
      errorCode: 'METHOD_NOT_ALLOWED',
      allowedMethods,
    });
  };
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // CORS & OPTIONS preflight handling for API endpoints (supports CORS_ORIGIN allowlist)
  const configuredOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const normalizedOrigin = origin.replace(/\/+$/, '');
      if (configuredOrigins.length === 0 || configuredOrigins.includes(normalizedOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range');
    res.setHeader('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Range, Content-Length');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    });
  });
  app.all('/api/health', methodNotAllowed(['GET', 'HEAD']));

  // List real studio demo tracks
  app.get('/api/demos', (_req, res) => {
    res.json({ demos: DEMO_TRACKS });
  });
  app.all('/api/demos', methodNotAllowed(['GET', 'HEAD']));

  // Synthesize real playable WAV audio + return transcription for a demo track
  app.post('/api/demos/:id/transcribe', async (req, res) => {
    try {
      const demoId = req.params.id;
      const fileId = `demo-${demoId}`;
      const wavFilename = `${fileId}.wav`;
      const wavPath = path.join(AUDIO_DIR, wavFilename);
      const audioUrl = `/api/audio/stream/${wavFilename}`;

      const { wavBuffer, transcription } = buildDemoTrackData(demoId, audioUrl);
      fs.writeFileSync(wavPath, wavBuffer);

      res.json({ transcription });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to prepare demo audio.',
        errorCode: 'DEMO_ERROR',
      });
    }
  });
  app.all('/api/demos/:id/transcribe', methodNotAllowed(['POST']));

  // Fetch real YouTube video metadata
  app.post('/api/youtube/metadata', async (req, res) => {
    try {
      const url = String(req.body?.url || req.body?.youtubeUrl || '');
      const metadata = await fetchYouTubeMetadata(url);
      res.json({ metadata });
    } catch (err) {
      if (err instanceof YouTubeError) {
        res.status(err.statusCode).json({ error: err.message, errorCode: err.errorCode });
        return;
      }
      res.status(500).json({
        error: 'Unable to retrieve song information. Please try again.',
        errorCode: 'METADATA_ERROR',
      });
    }
  });
  app.all('/api/youtube/metadata', methodNotAllowed(['POST']));

  // Attempt YouTube audio download + transcription; honestly inform user if audio is restricted
  app.post('/api/youtube/transcribe', async (req, res) => {
    let downloadedPath: string | undefined;
    try {
      const url = String(req.body?.url || req.body?.youtubeUrl || '');
      const mode = req.body?.mode === 'dsp' ? 'dsp' : 'ai';
      const metadata = await fetchYouTubeMetadata(url);

      const fileId = `yt-${metadata.videoId}-${crypto.randomBytes(4).toString('hex')}`;
      const download = await tryDownloadYouTubeAudio(metadata.url, AUDIO_DIR, fileId);

      if (!download.ok) {
        res.status(200).json({
          audioAvailable: false,
          metadata: {
            ...metadata,
            audioAvailable: false,
            unavailableReason: download.reason,
          },
        });
        return;
      }

      downloadedPath = download.filePath;
      const transcription = await runTranscriptionPipeline({
        inputPath: download.filePath,
        fileId,
        title: metadata.title,
        artist: metadata.author,
        sourceType: 'youtube',
        sourceUrl: metadata.url,
        thumbnailUrl: metadata.thumbnailUrl,
        mode,
      });

      try {
        if (fs.existsSync(download.filePath)) fs.unlinkSync(download.filePath);
      } catch {
        // ignore
      }

      res.json({
        audioAvailable: true,
        metadata: { ...metadata, audioAvailable: true },
        transcription,
      });
    } catch (err) {
      if (downloadedPath && fs.existsSync(downloadedPath)) {
        try {
          fs.unlinkSync(downloadedPath);
        } catch {
          // ignore
        }
      }
      if (err instanceof YouTubeError) {
        res.status(err.statusCode).json({ error: err.message, errorCode: err.errorCode });
        return;
      }
      res.status(500).json({
        error:
          err instanceof Error && err.message
            ? err.message
            : 'Something went wrong while processing your song.',
        errorCode: 'YOUTUBE_TRANSCRIBE_ERROR',
      });
    }
  });
  app.all('/api/youtube/transcribe', methodNotAllowed(['POST']));

  // Audio upload transcription endpoint (MP3, WAV, M4A, OGG, FLAC, WebM)
  app.post('/api/audio/upload', upload.single('audio'), async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({
        error: 'Please select an audio file to transcribe.',
        errorCode: 'MISSING_AUDIO_FILE',
      });
      return;
    }

    try {
      const fileId = `up-${crypto.randomBytes(6).toString('hex')}`;
      const rawTitle = String(req.body?.title || '').trim();
      const rawArtist = String(req.body?.artist || '').trim();
      const sourceUrl = String(req.body?.sourceUrl || '').trim() || undefined;
      const thumbnailUrl = String(req.body?.thumbnailUrl || '').trim() || undefined;
      const sourceType = sourceUrl ? 'youtube' : 'upload';
      const mode = req.body?.mode === 'dsp' ? 'dsp' : 'ai';

      const fallbackTitle =
        path.basename(file.originalname, path.extname(file.originalname)) || 'Uploaded Track';

      const transcription = await runTranscriptionPipeline({
        inputPath: file.path,
        fileId,
        title: rawTitle || fallbackTitle,
        artist: rawArtist || 'Uploaded Audio',
        sourceType,
        sourceUrl,
        thumbnailUrl,
        mode,
      });

      try {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      } catch {
        // ignore
      }

      res.json({ transcription });
    } catch (err) {
      try {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      } catch {
        // ignore
      }
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Something went wrong while processing your audio file.';
      res.status(500).json({ error: message, errorCode: 'UPLOAD_TRANSCRIBE_ERROR' });
    }
  });
  app.all('/api/audio/upload', methodNotAllowed(['POST']));

  // HTTP Range-capable audio stream for crisp seeking & playback speed changes
  app.get('/api/audio/stream/:fileId', (req, res) => {
    const safeName = path.basename(req.params.fileId);
    const fullPath = path.join(AUDIO_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Audio stream not found.', errorCode: 'AUDIO_NOT_FOUND' });
      return;
    }

    const stat = fs.statSync(fullPath);
    const total = stat.size;
    const ext = path.extname(safeName).toLowerCase();
    const contentType = ext === '.wav' ? 'audio/wav' : 'audio/mpeg';

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const rawStart = parseInt(parts[0], 10);
      const rawEnd = parts[1] ? parseInt(parts[1], 10) : total - 1;
      const start = Math.max(0, Math.min(total - 1, Number.isFinite(rawStart) ? rawStart : 0));
      const end = Math.max(start, Math.min(total - 1, Number.isFinite(rawEnd) ? rawEnd : total - 1));
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
      });
      fs.createReadStream(fullPath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': total,
        'Accept-Ranges': 'bytes',
        'Content-Type': contentType,
      });
      fs.createReadStream(fullPath).pipe(res);
    }
  });
  app.all('/api/audio/stream/:fileId', methodNotAllowed(['GET', 'HEAD']));

  // Ensure unknown /api/* routes always return structured JSON (never HTML fallback)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.', errorCode: 'NOT_FOUND' });
  });

  // Global JSON error handler for body-parser, multer, or unexpected Express errors
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (err instanceof multer.MulterError) {
        const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        const msg =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'The audio file exceeds the 50 MB size limit.'
            : 'Invalid audio upload request.';
        res.status(status).json({ error: msg, errorCode: err.code });
        return;
      }
      if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({ error: 'Invalid JSON request body.', errorCode: 'INVALID_JSON' });
        return;
      }
      if (req.path.startsWith('/api')) {
        res.status(500).json({
          error: 'Something went wrong while processing your request.',
          errorCode: 'INTERNAL_ERROR',
        });
        return;
      }
      next(err);
    }
  );

  return app;
}

export async function startServer() {
  const app = createApiApp();

  // Vite middleware in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Tabbit server running on http://0.0.0.0:${port}`);
  });
}

const isEntrypoint =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed to start Tabbit server:', err);
    process.exit(1);
  });
}

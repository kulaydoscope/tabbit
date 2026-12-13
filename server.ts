import 'dotenv/config';
import { execFile } from 'child_process';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { createServer as createViteServer } from 'vite';
import { buildDemoTrackData, DEMO_TRACKS } from './server/audio/demoTracks';
import { extractDspSummary, runLocalDspTranscription } from './server/audio/dsp';
import { transcribeAudioWithGemini } from './server/audio/geminiTranscriber';
import { fetchYouTubeMetadata, tryDownloadYouTubeAudio } from './server/youtube';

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

  // 1. High-quality stereo MP3 for browser audio player & seeking
  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    inputPath,
    '-vn',
    '-acodec',
    'libmp3lame',
    '-b:a',
    '192k',
    playbackPath,
  ]);

  // 2. Mono 22050Hz 16-bit PCM WAV for DSP onset/BPM/YIN/chromagram analysis
  await execFileAsync('ffmpeg', [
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
    '240', // analyze up to 4 minutes safely
    wavPath,
  ]);

  // 3. Compact mono 16kHz MP3 for Gemini multimodal audio analysis
  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    inputPath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-b:a',
    '64k',
    '-t',
    '240',
    aiMp3Path,
  ]);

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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // List real studio demo tracks
  app.get('/api/demos', (_req, res) => {
    res.json({ demos: DEMO_TRACKS });
  });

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
      });
    }
  });

  // Fetch real YouTube video metadata
  app.post('/api/youtube/metadata', async (req, res) => {
    try {
      const url = String(req.body?.url || '');
      const metadata = await fetchYouTubeMetadata(url);
      res.json({ metadata });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not fetch YouTube metadata.',
      });
    }
  });

  // Attempt YouTube audio download + transcription; honestly inform user if audio is restricted
  app.post('/api/youtube/transcribe', async (req, res) => {
    try {
      const url = String(req.body?.url || '');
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
      res.status(500).json({
        error: err instanceof Error ? err.message : 'YouTube transcription failed.',
      });
    }
  });

  // Audio upload transcription endpoint (MP3, WAV, M4A, OGG, FLAC, WebM)
  app.post('/api/audio/upload', upload.single('audio'), async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select an audio file to transcribe.' });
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
      const message = err instanceof Error ? err.message : 'Audio transcription failed.';
      res.status(500).json({ error: message });
    }
  });

  // HTTP Range-capable audio stream for crisp seeking & playback speed changes
  app.get('/api/audio/stream/:fileId', (req, res) => {
    const safeName = path.basename(req.params.fileId);
    const fullPath = path.join(AUDIO_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Audio stream not found.' });
      return;
    }

    const stat = fs.statSync(fullPath);
    const total = stat.size;
    const ext = path.extname(safeName).toLowerCase();
    const contentType = ext === '.wav' ? 'audio/wav' : 'audio/mpeg';

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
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

  // Vite middleware in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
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

startServer().catch((err) => {
  console.error('Failed to start Tabbit server:', err);
  process.exit(1);
});

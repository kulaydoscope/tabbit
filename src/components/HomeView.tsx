import {
  AlertCircle,
  ClipboardPaste,
  Clock,
  FileAudio,
  Guitar,
  Loader2,
  Play,
  Trash2,
  Upload,
  X,
  Youtube,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/app';
import { safeFetchJson } from '../lib/apiClient';
import { isValidYouTubeUrl } from '../lib/youtube';
import type { SongTranscription, YouTubeMetadata } from '../types/music';
import { formatTime } from './AudioPlayerBar';

interface DemoTrackSummary {
  id: string;
  title: string;
  artist: string;
  description: string;
  bpm: number;
  timeSignature: { numerator: number; denominator: number };
  keySignature: string;
  durationSec: number;
}

interface HomeViewProps {
  recentSongs: SongTranscription[];
  onOpenSong: (song: SongTranscription) => void;
  onDeleteSong: (songId: string) => void;
  onTranscriptionReady: (song: SongTranscription) => void;
}

const PROGRESS_STAGES = [
  'Checking source and retrieving metadata...',
  'Decoding audio waveform and transients...',
  'Tracking tempo, time signature, and chord changes...',
  'Transcribing musical notes and optimizing guitar fingerings...',
];

export function HomeView({
  recentSongs,
  onOpenSong,
  onDeleteSong,
  onTranscriptionReady,
}: HomeViewProps) {
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [analysisMode, setAnalysisMode] = useState<'ai' | 'dsp'>('ai');
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressStageIdx, setProgressStageIdx] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingYoutubeMeta, setPendingYoutubeMeta] = useState<YouTubeMetadata | null>(null);
  const [demos, setDemos] = useState<DemoTrackSummary[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [imgErrorIds, setImgErrorIds] = useState<Record<string, boolean>>({});

  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fallbackFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    safeFetchJson<{ demos?: DemoTrackSummary[] }>('/api/demos')
      .then((data) => {
        if (Array.isArray(data.demos)) setDemos(data.demos);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isProcessing) {
      setProgressStageIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setProgressStageIdx((prev) => Math.min(PROGRESS_STAGES.length - 1, prev + 1));
    }, 2200);
    return () => clearInterval(timer);
  }, [isProcessing]);

  const handlePasteClipboard = async () => {
    setErrorMessage(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text) setYoutubeUrl(text.trim());
    } catch {
      setErrorMessage('Clipboard access was denied. Please paste the YouTube link directly into the box.');
    }
  };

  const handleCancelProcessing = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    inFlightRef.current = false;
    setIsProcessing(false);
  };

  const handleYouTubeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || isProcessing) return;

    setErrorMessage(null);
    setPendingYoutubeMeta(null);

    const trimmed = youtubeUrl.trim();
    if (!trimmed) {
      setErrorMessage('Please paste a YouTube video URL to begin.');
      return;
    }
    if (!isValidYouTubeUrl(trimmed)) {
      setErrorMessage('That does not look like a valid YouTube link. Use youtube.com/watch?v=... or youtu.be/...');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    inFlightRef.current = true;
    setIsProcessing(true);

    try {
      const data = await safeFetchJson<{
        audioAvailable?: boolean;
        metadata?: YouTubeMetadata;
        transcription?: SongTranscription;
      }>('/api/youtube/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, mode: analysisMode }),
        signal: controller.signal,
      });

      if (!data.audioAvailable && data.metadata) {
        setPendingYoutubeMeta(data.metadata);
        return;
      }

      if (data.transcription) {
        onTranscriptionReady(data.transcription);
        return;
      }

      throw new Error('Unable to retrieve song information. Please try again.');
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setErrorMessage('Transcription cancelled.');
      } else {
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : 'Something went wrong while processing your song.'
        );
      }
    } finally {
      inFlightRef.current = false;
      setIsProcessing(false);
      abortRef.current = null;
    }
  };

  const uploadAudioFile = async (file: File, linkedMeta?: YouTubeMetadata | null) => {
    if (inFlightRef.current || isProcessing) return;
    setErrorMessage(null);
    const controller = new AbortController();
    abortRef.current = controller;
    inFlightRef.current = true;
    setIsProcessing(true);

    try {
      const formData = new FormData();
      formData.append('audio', file);
      formData.append('mode', analysisMode);
      if (linkedMeta) {
        formData.append('title', linkedMeta.title);
        formData.append('artist', linkedMeta.author);
        formData.append('sourceUrl', linkedMeta.url);
        formData.append('thumbnailUrl', linkedMeta.thumbnailUrl);
      }

      const data = await safeFetchJson<{ transcription?: SongTranscription }>('/api/audio/upload', {
        method: 'POST',
        body: formData,
        signal: controller.signal,
      });

      if (data.transcription) {
        setPendingYoutubeMeta(null);
        onTranscriptionReady(data.transcription);
        return;
      }

      throw new Error('Something went wrong while processing your audio file.');
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setErrorMessage('Audio upload and transcription cancelled.');
      } else {
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : 'Something went wrong while processing your audio file.'
        );
      }
    } finally {
      inFlightRef.current = false;
      setIsProcessing(false);
      abortRef.current = null;
    }
  };

  const handleLoadDemo = async (demoId: string) => {
    if (inFlightRef.current || isProcessing) return;
    setErrorMessage(null);
    const controller = new AbortController();
    abortRef.current = controller;
    inFlightRef.current = true;
    setIsProcessing(true);

    try {
      const data = await safeFetchJson<{ transcription?: SongTranscription }>(
        `/api/demos/${encodeURIComponent(demoId)}/transcribe`,
        {
          method: 'POST',
          signal: controller.signal,
        }
      );
      if (data.transcription) {
        onTranscriptionReady(data.transcription);
        return;
      }
      throw new Error('Unable to load studio sample.');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : 'Unable to load studio sample. Please try again.'
        );
      }
    } finally {
      inFlightRef.current = false;
      setIsProcessing(false);
      abortRef.current = null;
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-12">
      {/* Hero & Primary Input */}
      <section id="transcribe-input" className="space-y-6">
        <div className="max-w-2xl space-y-2.5">
          <h1 className="text-[clamp(2rem,4vw,3.1rem)] font-display font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.12] [text-wrap:balance]">
            {APP_CONFIG.tagline}
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed">
            Paste any YouTube link or upload an audio track to generate synchronized six-string guitar tabs, chord diagrams, and beat subdivisions—completely free.
          </p>
        </div>

        {/* YouTube URL Form */}
        <form onSubmit={handleYouTubeSubmit} noValidate className="space-y-3">
          <label
            htmlFor="youtube-url-input"
            className="block text-xs font-medium text-slate-600 dark:text-slate-400"
          >
            YouTube Video URL
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 flex items-center">
              <Youtube
                aria-hidden="true"
                className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none"
              />
              <input
                id="youtube-url-input"
                type="url"
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                disabled={isProcessing}
                className="w-full h-11 pl-10 pr-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#191C24] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={handlePasteClipboard}
                disabled={isProcessing}
                className="absolute right-2 h-7 px-2.5 inline-flex items-center gap-1 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>Paste URL</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={isProcessing}
              className="h-11 px-5 inline-flex items-center justify-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <span>Start Transcription</span>
              )}
            </button>
          </div>

          {/* Minimal Analysis Mode & Audio Upload Trigger */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <span>Engine:</span>
              <button
                type="button"
                onClick={() => setAnalysisMode('ai')}
                aria-pressed={analysisMode === 'ai'}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  analysisMode === 'ai'
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                    : 'hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                AI + DSP Hybrid
              </button>
              <button
                type="button"
                onClick={() => setAnalysisMode('dsp')}
                aria-pressed={analysisMode === 'dsp'}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  analysisMode === 'dsp'
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                    : 'hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Local DSP Only
              </button>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isProcessing}
              className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Or upload an audio file (MP3, WAV, M4A)</span>
            </button>
          </div>
        </form>

        {/* Active Transcription Progress Card */}
        {isProcessing && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/20 p-4 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Loader2 className="w-5 h-5 text-amber-600 dark:text-amber-400 animate-spin shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Transcribing audio
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                  {PROGRESS_STAGES[progressStageIdx]}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCancelProcessing}
              className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#191C24] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          </div>
        )}

        {/* Validation / Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 p-4 flex items-start gap-3 text-sm text-red-800 dark:text-red-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Honest YouTube Audio Restriction Fallback Card */}
        {pendingYoutubeMeta && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              <div className="w-full sm:w-40 aspect-video rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 flex items-center justify-center">
                {!imgErrorIds[pendingYoutubeMeta.videoId] ? (
                  <img
                    src={pendingYoutubeMeta.thumbnailUrl}
                    alt={pendingYoutubeMeta.title}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setImgErrorIds((prev) => ({
                        ...prev,
                        [pendingYoutubeMeta.videoId]: true,
                      }))
                    }
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Guitar className="w-7 h-7 text-slate-400" />
                )}
              </div>

              <div className="space-y-1.5 flex-1 min-w-0">
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                  Video found · Direct audio stream restricted by YouTube
                </p>
                <h2 className="text-base font-display font-bold text-slate-900 dark:text-slate-100 truncate">
                  {pendingYoutubeMeta.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {pendingYoutubeMeta.author}
                  {pendingYoutubeMeta.durationSec
                    ? ` · ${formatTime(pendingYoutubeMeta.durationSec)}`
                    : ''}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 pt-1 leading-relaxed">
                  {pendingYoutubeMeta.unavailableReason ||
                    'YouTube blocked automated audio extraction for this link. Upload the song audio file below to transcribe this exact track accurately.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <input
                ref={fallbackFileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.webm"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) uploadAudioFile(file, pendingYoutubeMeta);
                }}
              />
              <button
                type="button"
                onClick={() => fallbackFileInputRef.current?.click()}
                className="h-9 px-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-amber-400 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Audio for &ldquo;{pendingYoutubeMeta.title}&rdquo;</span>
              </button>
              <button
                type="button"
                onClick={() => setPendingYoutubeMeta(null)}
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Drag-and-Drop Audio Upload Area */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) uploadAudioFile(file);
          }}
          className={`rounded-xl border border-dashed transition-colors p-6 flex flex-col sm:flex-row items-center justify-between gap-4 ${
            isDragging
              ? 'border-amber-500 bg-amber-500/10'
              : 'border-slate-300 dark:border-slate-700/80 bg-white/70 dark:bg-[#191C24]/70'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div className="h-10 w-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0">
              <FileAudio className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Direct Audio Upload
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Drop an MP3, WAV, M4A, OGG, or FLAC file (up to 50 MB) to run full audio analysis.
              </p>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.webm"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) uploadAudioFile(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isProcessing}
            className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111318] text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Choose Audio File</span>
          </button>
        </div>
      </section>

      {/* Real Studio Audio Samples */}
      <section id="studio-samples" className="space-y-4">
        <div>
          <h2 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
            Studio Audio Samples
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Try instant synchronized playback with real guitar audio and multi-part tabs.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {demos.map((demo) => (
            <button
              key={demo.id}
              type="button"
              onClick={() => handleLoadDemo(demo.id)}
              disabled={isProcessing}
              className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] p-4 hover:border-amber-500/60 transition-colors flex flex-col justify-between gap-3 cursor-pointer disabled:opacity-60"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                    {demo.title}
                  </span>
                  <Play className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {demo.description}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                <span>{demo.bpm} BPM</span>
                <span aria-hidden="true">·</span>
                <span>
                  {demo.timeSignature.numerator}/{demo.timeSignature.denominator}
                </span>
                <span aria-hidden="true">·</span>
                <span>{demo.keySignature}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Recent Transcriptions Library */}
      <section id="recent-songs" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
            Recent Transcriptions
          </h2>
          {recentSongs.length > 0 && (
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {recentSongs.length} saved
            </span>
          )}
        </div>

        {recentSongs.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No saved transcriptions yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Transcribe a YouTube track, upload an audio file, or open a Studio Sample above to save it here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#191C24] overflow-hidden">
            {recentSongs.map((song) => (
              <div
                key={song.id}
                className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onOpenSong(song)}
                  className="flex items-center gap-3.5 flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 overflow-hidden">
                    {song.thumbnailUrl && !imgErrorIds[song.id] ? (
                      <img
                        src={song.thumbnailUrl}
                        alt={song.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setImgErrorIds((prev) => ({ ...prev, [song.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Guitar className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {song.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="truncate max-w-[180px]">{song.artist}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{Math.round(song.bpm)} BPM</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {song.timeSignature.numerator}/{song.timeSignature.denominator}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="w-3 h-3" />
                        {formatTime(song.durationSec)}
                      </span>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onDeleteSong(song.id)}
                  aria-label={`Delete '${song.title}'`}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

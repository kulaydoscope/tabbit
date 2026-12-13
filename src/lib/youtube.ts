const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export interface ParsedYouTubeUrl {
  valid: boolean;
  videoId: string | null;
  canonicalUrl: string | null;
}

export function parseYouTubeUrl(rawUrl: string): ParsedYouTubeUrl {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, videoId: null, canonicalUrl: null };
  }

  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

    let videoId: string | null = null;
    if (host === 'youtu.be') {
      const candidate = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      if (YOUTUBE_ID_REGEX.test(candidate)) {
        videoId = candidate;
      }
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com'
    ) {
      if (parsed.pathname === '/watch') {
        const v = parsed.searchParams.get('v') ?? '';
        if (YOUTUBE_ID_REGEX.test(v)) {
          videoId = v;
        }
      } else if (
        parsed.pathname.startsWith('/shorts/') ||
        parsed.pathname.startsWith('/embed/') ||
        parsed.pathname.startsWith('/live/')
      ) {
        const parts = parsed.pathname.split('/').filter(Boolean);
        const candidate = parts[1] ?? '';
        if (YOUTUBE_ID_REGEX.test(candidate)) {
          videoId = candidate;
        }
      }
    }

    if (!videoId) {
      return { valid: false, videoId: null, canonicalUrl: null };
    }

    return {
      valid: true,
      videoId,
      canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    };
  } catch {
    return { valid: false, videoId: null, canonicalUrl: null };
  }
}

export function isValidYouTubeUrl(rawUrl: string): boolean {
  return parseYouTubeUrl(rawUrl).valid;
}

export function getYouTubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

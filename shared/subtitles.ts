export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

function parseTimestamp(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] ?? 0;
}

/**
 * Parses standard WebVTT or SRT subtitle text into sorted cue intervals.
 */
export function parseVttToCues(vtt: string | undefined | null): SubtitleCue[] {
  if (!vtt || typeof vtt !== 'string') return [];
  const normalized = vtt.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0 || lines[0].startsWith('NOTE')) continue;

    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx < 0) continue;

    const [startStr, endPart] = lines[timeLineIdx].split('-->');
    if (!startStr || !endPart) continue;
    const endStr = endPart.trim().split(/\s+/)[0];
    const start = parseTimestamp(startStr);
    const end = parseTimestamp(endStr);
    if (end <= start) continue;

    const text = lines
      .slice(timeLineIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (!text) continue;

    cues.push({ start, end, text });
  }

  return cues.sort((a, b) => a.start - b.start);
}

export function findActiveCue(cues: SubtitleCue[], currentSeconds: number): SubtitleCue | null {
  for (const cue of cues) {
    if (currentSeconds >= cue.start && currentSeconds <= cue.end) {
      return cue;
    }
  }
  return null;
}

export function hasCueNearOffset(
  cues: SubtitleCue[],
  offsetSeconds: number,
  windowBefore = 15,
  windowAfter = 25,
): boolean {
  const low = Math.max(0, offsetSeconds - windowBefore);
  const high = offsetSeconds + windowAfter;
  return cues.some((c) => c.end >= low && c.start <= high);
}

export function splitBilingualCueText(rawText: string): { fa: string; en?: string } {
  const marker = '\n⟨EN⟩ ';
  const idx = rawText.indexOf(marker);
  if (idx >= 0) {
    return {
      fa: rawText.slice(0, idx).trim(),
      en: rawText.slice(idx + marker.length).trim() || undefined,
    };
  }
  return { fa: rawText.trim() };
}

export function normalizeToWebVtt(raw: string): string {
  const cleaned = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const converted = cleaned.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return converted.startsWith('WEBVTT') ? converted : `WEBVTT\n\n${converted}`;
}

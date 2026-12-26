import { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Maximize2,
  Minimize2,
  Volume1,
  Volume2,
  VolumeX,
  AlertTriangle,
  VideoOff,
  Loader2,
  Subtitles,
  Languages,
  AudioLines,
  Check,
  ChevronUp,
} from 'lucide-react';
import type {
  BroadcastState,
  ScientificGlossaryTerm,
  TranslationMode,
  TranslationStatus,
  VideoItem,
} from '../../shared/types.ts';
import { toPersianDigits } from '../../shared/broadcast.ts';
import {
  findActiveCue,
  hasCueNearOffset,
  parseVttToCues,
  splitBilingualCueText,
} from '../../shared/subtitles.ts';
import {
  ensureBroadcastSubtitles,
  fetchPersianDubAudio,
  reportPlaybackError,
} from '../lib/api.ts';

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
            onError?: (e: { data: number }) => void;
          };
        },
      ) => YTPlayerInstance;
      PlayerState?: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  playVideo: () => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  setVolume: (vol: number) => void;
  getCurrentTime: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

export type RealPlayerStatus =
  | 'no_media'
  | 'loading'
  | 'buffering'
  | 'playing'
  | 'iframe_loaded'
  | 'paused'
  | 'error'
  | 'emergency_stop';

function isSafeHttpsUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById('yt-iframe-api-script');
    const prevReady = window.onYouTubeIframeAPIReady;
    const timeout = setTimeout(() => reject(new Error('YouTube API timeout')), 15000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      prevReady?.();
      resolve();
    };
    if (!existing) {
      const tag = document.createElement('script');
      tag.id = 'yt-iframe-api-script';
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        clearTimeout(timeout);
        ytApiPromise = null;
        reject(new Error('YouTube API load failed'));
      };
      document.head.appendChild(tag);
    }
  });
  return ytApiPromise;
}

interface BroadcastPlayerProps {
  state: BroadcastState;
  liveElapsedSeconds: number;
  liveRemainingSeconds?: number;
  liveProgressPercent?: number;
  connectionOk: boolean;
  backendConnected?: boolean;
  onRequestRefresh: () => void;
  onRealStatusChange?: (status: RealPlayerStatus) => void;
}

export function BroadcastPlayer({
  state,
  liveElapsedSeconds,
  connectionOk,
  backendConnected = true,
  onRequestRefresh,
  onRealStatusChange,
}: BroadcastPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const ytHostRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const htmlVideoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const dubAudioRef = useRef<HTMLAudioElement | null>(null);
  const dubBlobCacheRef = useRef<Map<string, string>>(new Map());
  const lastDubCueKeyRef = useRef<string>('');
  const isDubSpeakingRef = useRef(false);
  const translationMenuRef = useRef<HTMLDivElement>(null);
  const reportedErrorIdsRef = useRef<Set<string>>(new Set());
  const userInteractedRef = useRef(false);
  const triedAutoUnmuteRef = useRef<string>('');
  const initialDirectSeekDoneRef = useRef<string>('');
  const hasStartedPlaybackRef = useRef(false);
  const internalSyncSeekRef = useRef(false);
  const liveElapsedRef = useRef(liveElapsedSeconds);
  const volumeRef = useRef(85);
  const mutedRef = useRef(true);
  const lastEnsureCallRef = useRef<number>(0);
  const lastServerConfirmedRef = useRef<{ videoId: string; offset: number; at: number } | null>(null);

  liveElapsedRef.current = liveElapsedSeconds;

  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(85);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [playerStatus, setPlayerStatus] = useState<RealPlayerStatus>('no_media');
  const [audioBlockedNotice, setAudioBlockedNotice] = useState(false);
  const [autoplayBlockedNotice, setAutoplayBlockedNotice] = useState(false);
  const [mediaTime, setMediaTime] = useState<number | null>(null);
  const [autoSubtitleVtt, setAutoSubtitleVtt] = useState<string>('');
  const [autoBilingualVtt, setAutoBilingualVtt] = useState<string>('');
  const [glossaryTerms, setGlossaryTerms] = useState<ScientificGlossaryTerm[]>([]);
  const [autoSubtitleVideoId, setAutoSubtitleVideoId] = useState<string>('');
  const [translationMode, setTranslationMode] = useState<TranslationMode>(() => {
    try {
      const saved = window.localStorage.getItem('ikiu-geotv-translation-mode');
      if (saved === 'off' || saved === 'persian' || saved === 'bilingual' || saved === 'dub') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'persian';
  });
  const [translationMenuOpen, setTranslationMenuOpen] = useState(false);
  const [translationStatus, setTranslationStatus] = useState<TranslationStatus | 'idle'>('idle');
  const [translationMessage, setTranslationMessage] = useState<string>('');
  const [translationGenerating, setTranslationGenerating] = useState<boolean>(false);
  const [dubSpeaking, setDubSpeaking] = useState<boolean>(false);
  const [ensureTick, setEnsureTick] = useState<number>(0);

  const translationEnabled = translationMode !== 'off';
  volumeRef.current = volume;
  mutedRef.current = muted;

  const video: VideoItem | null = state.currentVideo;

  const isExternalHls = Boolean(
    state.network.streamMode === 'external_hls' && isSafeHttpsUrl(state.network.hlsUrl),
  );
  const hasRealYouTube = Boolean(
    !isExternalHls && video && !video.embedPending && video.source === 'youtube' && video.embedId.trim(),
  );
  const hasRealAparat = Boolean(
    !isExternalHls && video && !video.embedPending && video.source === 'aparat' && video.embedId.trim(),
  );
  const hasDirectStream = Boolean(
    !isExternalHls &&
      video &&
      !video.embedPending &&
      video.source === 'direct' &&
      isSafeHttpsUrl(video.url),
  );
  const hasExternalEmbed = Boolean(
    !isExternalHls &&
      video &&
      !video.embedPending &&
      video.source === 'external_embed' &&
      isSafeHttpsUrl(video.url),
  );

  const hasCustomVolumeControl = isExternalHls || hasDirectStream || hasRealYouTube;
  const hasPlayableSource =
    !state.isEmergencyStopped &&
    (isExternalHls || hasDirectStream || hasRealYouTube || hasRealAparat || hasExternalEmbed);

  const updateStatus = (next: RealPlayerStatus) => {
    setPlayerStatus(next);
    onRealStatusChange?.(next);
  };

  const performInternalVideoSeek = (el: HTMLVideoElement, targetSec: number) => {
    if (!Number.isFinite(el.duration) || el.duration <= 1) return;
    const clamped = Math.min(Math.max(0, targetSec), Math.max(0, el.duration - 0.5));
    internalSyncSeekRef.current = true;
    try {
      el.currentTime = clamped;
    } catch {
      // ignore if media not yet seekable
    } finally {
      window.setTimeout(() => {
        internalSyncSeekRef.current = false;
      }, 250);
    }
  };

  // Apply volume & mute directly to the active player (respecting live Persian dubbing ducking)
  const applyVolumeToPlayer = (nextVol: number, nextMuted: boolean) => {
    const effectiveVol = isDubSpeakingRef.current ? Math.min(nextVol, Math.round(nextVol * 0.22)) : nextVol;
    if (hasRealYouTube && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setVolume(effectiveVol);
        if (nextMuted) ytPlayerRef.current.mute();
        else {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.playVideo();
        }
      } catch {
        // ignore if player not ready
      }
    } else if ((isExternalHls || hasDirectStream) && htmlVideoRef.current) {
      htmlVideoRef.current.volume = effectiveVol / 100;
      htmlVideoRef.current.muted = nextMuted;
      if (!nextMuted && htmlVideoRef.current.paused && !state.isEmergencyStopped) {
        void htmlVideoRef.current.play().catch(() => {});
      }
    }
    if (dubAudioRef.current) {
      dubAudioRef.current.volume = nextMuted ? 0 : nextVol / 100;
    }
  };

  const toggleMute = () => {
    userInteractedRef.current = true;
    const nextMuted = !mutedRef.current;
    const targetVol = !nextMuted && volumeRef.current === 0 ? 85 : volumeRef.current;
    if (!nextMuted && volumeRef.current === 0) setVolume(targetVol);
    setMuted(nextMuted);
    setAudioBlockedNotice(false);
    applyVolumeToPlayer(targetVol, nextMuted);
  };

  const handleVolumeChange = (nextVol: number) => {
    userInteractedRef.current = true;
    const clamped = Math.max(0, Math.min(100, Math.round(nextVol)));
    setVolume(clamped);
    const shouldMute = clamped === 0;
    setMuted(shouldMute);
    if (!shouldMute) setAudioBlockedNotice(false);
    applyVolumeToPlayer(clamped, shouldMute);
  };

  const stepVolume = (delta: number) => {
    const base = mutedRef.current ? 0 : volumeRef.current;
    handleVolumeChange(base + delta);
  };

  // Fullscreen sync
  useEffect(() => {
    const handler = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  // Television-mode keyboard guard: forbid pause/seek/restart keys; allow volume up/down & mute
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      const forbiddenKeys = new Set([
        ' ',
        'ArrowLeft',
        'ArrowRight',
        'Home',
        'End',
        'MediaPlayPause',
        'MediaStop',
        'MediaTrackPrevious',
        'MediaTrackNext',
      ]);
      const forbiddenCodes = new Set(['Space', 'KeyJ', 'KeyK', 'KeyL', 'KeyR']);

      if (forbiddenKeys.has(e.key) || forbiddenCodes.has(e.code)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      if (!hasCustomVolumeControl) return;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        stepVolume(5);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        stepVolume(-5);
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    // Block OS / Bluetooth / Notification-bar media controls from seeking, pausing, or restarting live TV
    const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
    const lockedActions: MediaSessionAction[] = [
      'pause',
      'seekbackward',
      'seekforward',
      'seekto',
      'previoustrack',
      'nexttrack',
      'stop',
    ];
    if (ms && typeof ms.setActionHandler === 'function') {
      for (const action of lockedActions) {
        try {
          ms.setActionHandler(action, () => {
            if (htmlVideoRef.current && hasDirectStream && !state.isEmergencyStopped) {
              performInternalVideoSeek(htmlVideoRef.current, liveElapsedRef.current);
              void htmlVideoRef.current.play().catch(() => {});
            }
          });
        } catch {
          // action not supported by this browser
        }
      }
    }

    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (ms && typeof ms.setActionHandler === 'function') {
        for (const action of lockedActions) {
          try {
            ms.setActionHandler(action, null);
          } catch {
            // ignore
          }
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasCustomVolumeControl, hasDirectStream, state.isEmergencyStopped]);

  // Close Advanced Translation menu on outside click
  useEffect(() => {
    if (!translationMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (translationMenuRef.current && !translationMenuRef.current.contains(e.target as Node)) {
        setTranslationMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [translationMenuOpen]);

  // Stop active dubbing speech cleanly
  const stopDubbingAudio = () => {
    isDubSpeakingRef.current = false;
    setDubSpeaking(false);
    if (dubAudioRef.current) {
      try {
        dubAudioRef.current.pause();
        dubAudioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    applyVolumeToPlayer(volumeRef.current, mutedRef.current);
  };

  // Reset honest state when active broadcast item changes
  useEffect(() => {
    setPlaybackError(null);
    setAutoplayBlockedNotice(false);
    setAudioBlockedNotice(false);
    setMediaTime(null);
    hasStartedPlaybackRef.current = false;
    if (video?.id !== autoSubtitleVideoId) {
      stopDubbingAudio();
      lastDubCueKeyRef.current = '';
      lastServerConfirmedRef.current = null;
      lastEnsureCallRef.current = 0;
      setAutoSubtitleVideoId(video?.id ?? '');
      setAutoSubtitleVtt(video?.subtitleVtt ?? '');
      setAutoBilingualVtt(video?.subtitleBilingualVtt ?? video?.subtitleVtt ?? '');
      setGlossaryTerms(video?.subtitleGlossary ?? []);
      setTranslationGenerating(false);
      setTranslationStatus(
        video?.originalLanguage === 'fa' || video?.languagePriority === 1
          ? 'persian_native'
          : video?.subtitleStatus === 'ready'
            ? 'ready'
            : 'idle',
      );
      setTranslationMessage('');
    }
    if (state.isEmergencyStopped) {
      updateStatus('emergency_stop');
    } else if (!hasPlayableSource) {
      updateStatus('no_media');
    } else {
      updateStatus('loading');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.isEmergencyStopped, hasPlayableSource, video?.id, video?.embedId, video?.url, isExternalHls]);

  // Keep synced with server-pushed subtitle updates without overwriting newer/longer local cues
  useEffect(() => {
    if (!video?.id) return;
    const isSameVideo = video.id === autoSubtitleVideoId;
    if (
      video.subtitleVtt &&
      (!isSameVideo ||
        video.subtitleVtt.length > autoSubtitleVtt.length ||
        (video.subtitleStatus === 'ready' && translationStatus !== 'ready'))
    ) {
      setAutoSubtitleVideoId(video.id);
      setAutoSubtitleVtt(video.subtitleVtt);
    }
    if (
      video.subtitleBilingualVtt &&
      (!isSameVideo ||
        video.subtitleBilingualVtt.length > autoBilingualVtt.length ||
        (video.subtitleStatus === 'ready' && translationStatus !== 'ready'))
    ) {
      setAutoBilingualVtt(video.subtitleBilingualVtt);
    }
    if (video.subtitleGlossary && video.subtitleGlossary.length > glossaryTerms.length) {
      setGlossaryTerms(video.subtitleGlossary);
    }
    if (video.subtitleStatus === 'ready' && translationStatus !== 'ready') {
      setTranslationStatus('ready');
      setTranslationGenerating(false);
      setTranslationMessage('');
    }
  }, [
    video?.id,
    video?.subtitleVtt,
    video?.subtitleBilingualVtt,
    video?.subtitleGlossary,
    video?.subtitleStatus,
    autoSubtitleVideoId,
    autoSubtitleVtt,
    autoBilingualVtt,
    glossaryTerms.length,
    translationStatus,
  ]);

  const effectiveSubtitleVtt =
    video && autoSubtitleVideoId === video.id
      ? translationMode === 'bilingual' && autoBilingualVtt
        ? autoBilingualVtt
        : autoSubtitleVtt
      : translationMode === 'bilingual' && video?.subtitleBilingualVtt
        ? video.subtitleBilingualVtt
        : video?.subtitleVtt ?? '';

  const subtitleCues = useMemo(
    () => parseVttToCues(effectiveSubtitleVtt),
    [effectiveSubtitleVtt],
  );

  const effectivePlaybackSeconds =
    hasDirectStream && mediaTime !== null ? mediaTime : liveElapsedSeconds;

  const activeSubtitleCue = useMemo(
    () => findActiveCue(subtitleCues, effectivePlaybackSeconds),
    [subtitleCues, effectivePlaybackSeconds],
  );

  const parsedActiveCue = useMemo(
    () => (activeSubtitleCue ? splitBilingualCueText(activeSubtitleCue.text) : null),
    [activeSubtitleCue],
  );

  const localHasCurrentCueCoverage = useMemo(() => {
    if (!video) return false;
    if (
      video.originalLanguage === 'fa' ||
      video.languagePriority === 1 ||
      video.subtitleStatus === 'ready'
    ) {
      return true;
    }
    return hasCueNearOffset(subtitleCues, effectivePlaybackSeconds, 8, 16);
  }, [video, subtitleCues, effectivePlaybackSeconds]);

  // Self-healing continuous polling around the active live broadcast second
  useEffect(() => {
    if (!translationEnabled || !video || state.isEmergencyStopped || !hasPlayableSource) return;
    if (!backendConnected) {
      if (video.originalLanguage === 'fa' || video.languagePriority === 1) {
        setTranslationStatus('persian_native');
        setTranslationMessage('این برنامه به زبان فارسی است و نیازی به ترجمه ندارد.');
      } else if (video.subtitleVtt) {
        setTranslationStatus('ready');
        setTranslationMessage('');
      } else {
        setTranslationStatus('unavailable');
        setTranslationMessage('ترجمه خودکار آنلاین نیازمند اتصال به سرور Backend است.');
      }
      setTranslationGenerating(false);
      return;
    }

    let cancelled = false;
    let pollTimer: number | null = null;

    const check = async () => {
      const currentOffset = liveElapsedRef.current;
      lastEnsureCallRef.current = Date.now();
      try {
        const res = await ensureBroadcastSubtitles(video.id, currentOffset);
        if (cancelled) return;
        setTranslationStatus(res.status);
        setTranslationMessage(res.message || '');
        setTranslationGenerating(Boolean(res.generating));
        if (res.hasCurrentOffsetCoverage) {
          lastServerConfirmedRef.current = {
            videoId: video.id,
            offset: currentOffset,
            at: Date.now(),
          };
        }
        if (res.subtitleVtt) {
          setAutoSubtitleVideoId(video.id);
          setAutoSubtitleVtt((prev) =>
            res.subtitleVtt.length >= prev.length || res.status === 'ready' ? res.subtitleVtt : prev,
          );
        }
        if (res.subtitleBilingualVtt) {
          setAutoBilingualVtt((prev) =>
            res.subtitleBilingualVtt &&
            (res.subtitleBilingualVtt.length >= prev.length || res.status === 'ready')
              ? res.subtitleBilingualVtt
              : prev,
          );
        }
        if (res.glossary && res.glossary.length > 0) {
          setGlossaryTerms((prev) => (res.glossary && res.glossary.length >= prev.length ? res.glossary : prev));
        }

        if (res.status === 'persian_native' || res.status === 'unavailable' || res.status === 'ready') {
          return;
        }
        if (!res.hasCurrentOffsetCoverage || res.status === 'generating') {
          pollTimer = window.setTimeout(() => void check(), 3_500);
        } else {
          pollTimer = window.setTimeout(() => void check(), 10_000);
        }
      } catch {
        if (cancelled) return;
        setTranslationGenerating(false);
        pollTimer = window.setTimeout(() => void check(), 8_000);
      }
    };

    void check();

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
    };
  }, [translationEnabled, backendConnected, video?.id, state.isEmergencyStopped, hasPlayableSource, ensureTick]);

  // Immediately wake ensureBroadcastSubtitles if playback enters an uncovered minute
  useEffect(() => {
    if (
      !backendConnected ||
      !translationEnabled ||
      !video ||
      state.isEmergencyStopped ||
      !hasPlayableSource ||
      localHasCurrentCueCoverage ||
      translationStatus === 'persian_native' ||
      translationStatus === 'unavailable' ||
      translationStatus === 'ready'
    ) {
      return;
    }
    const now = Date.now();
    const confirmed = lastServerConfirmedRef.current;
    if (
      confirmed &&
      confirmed.videoId === video.id &&
      Math.abs(effectivePlaybackSeconds - confirmed.offset) < 14 &&
      now - confirmed.at < 12_000
    ) {
      return;
    }
    if (now - lastEnsureCallRef.current < 3_800) {
      return;
    }
    setEnsureTick((n) => n + 1);
  }, [
    backendConnected,
    translationEnabled,
    video,
    state.isEmergencyStopped,
    hasPlayableSource,
    localHasCurrentCueCoverage,
    translationStatus,
    effectivePlaybackSeconds,
  ]);

  const handleSelectTranslationMode = (nextMode: TranslationMode) => {
    setTranslationMenuOpen(false);
    setTranslationMode(nextMode);
    try {
      window.localStorage.setItem('ikiu-geotv-translation-mode', nextMode);
    } catch {
      // ignore storage errors
    }
    if (nextMode !== 'dub') {
      stopDubbingAudio();
    } else {
      // Switching to voice dubbing counts as a clear user audio gesture
      userInteractedRef.current = true;
      lastDubCueKeyRef.current = '';
      if (mutedRef.current) {
        const nextVol = volumeRef.current > 0 ? volumeRef.current : 85;
        setVolume(nextVol);
        setMuted(false);
        setAudioBlockedNotice(false);
        applyVolumeToPlayer(nextVol, false);
      }
    }

    if (nextMode === 'off') {
      setTranslationMessage('');
      return;
    }
    if (video && (video.originalLanguage === 'fa' || video.languagePriority === 1)) {
      setTranslationStatus('persian_native');
      setTranslationMessage('این برنامه به زبان فارسی است و نیازی به ترجمه ندارد.');
      return;
    }
    if (localHasCurrentCueCoverage || video?.subtitleStatus === 'ready') {
      setTranslationStatus('ready');
      setTranslationMessage('');
      return;
    }
    setTranslationStatus('generating');
    setTranslationMessage('در حال ترجمه بخش جاری…');
    setEnsureTick((n) => n + 1);
  };

  const matchedGlossaryTerms = useMemo(() => {
    if (translationMode !== 'bilingual' || !parsedActiveCue?.en || glossaryTerms.length === 0) return [];
    const lowerEn = parsedActiveCue.en.toLowerCase();
    return glossaryTerms.filter((t) => lowerEn.includes(t.en.toLowerCase())).slice(0, 2);
  }, [translationMode, parsedActiveCue?.en, glossaryTerms]);

  // Real-time Persian AI Dubbing synchronizer (plays natural Persian voiceover & ducks documentary audio)
  useEffect(() => {
    if (
      translationMode !== 'dub' ||
      !video ||
      !parsedActiveCue?.fa ||
      !activeSubtitleCue ||
      muted ||
      state.isEmergencyStopped ||
      !hasPlayableSource
    ) {
      if (translationMode !== 'dub' || muted) {
        stopDubbingAudio();
      }
      return;
    }

    const cueKey = `${video.id}:${activeSubtitleCue.start.toFixed(1)}:${parsedActiveCue.fa}`;
    if (lastDubCueKeyRef.current === cueKey) return;
    lastDubCueKeyRef.current = cueKey;

    let cancelled = false;
    const speakText = parsedActiveCue.fa;

    const beginDuck = () => {
      isDubSpeakingRef.current = true;
      setDubSpeaking(true);
      applyVolumeToPlayer(volumeRef.current, mutedRef.current);
    };

    const endDuck = () => {
      isDubSpeakingRef.current = false;
      setDubSpeaking(false);
      applyVolumeToPlayer(volumeRef.current, mutedRef.current);
    };

    const fallbackWebSpeech = () => {
      if (cancelled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        endDuck();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(speakText);
        utter.lang = 'fa-IR';
        utter.rate = 1.08;
        utter.volume = Math.max(0.2, volumeRef.current / 100);
        utter.onstart = beginDuck;
        utter.onend = endDuck;
        utter.onerror = endDuck;
        beginDuck();
        window.speechSynthesis.speak(utter);
      } catch {
        endDuck();
      }
    };

    const playWavUrl = async (objUrl: string) => {
      if (cancelled) return;
      if (!dubAudioRef.current) {
        dubAudioRef.current = new Audio();
      }
      const audioEl = dubAudioRef.current;
      audioEl.pause();
      audioEl.src = objUrl;
      audioEl.volume = mutedRef.current ? 0 : volumeRef.current / 100;
      audioEl.playbackRate = 1.06;
      audioEl.onended = endDuck;
      audioEl.onerror = endDuck;
      beginDuck();
      try {
        await audioEl.play();
      } catch {
        endDuck();
      }
    };

    const cachedUrl = dubBlobCacheRef.current.get(speakText);
    if (cachedUrl) {
      void playWavUrl(cachedUrl);
    } else if (!backendConnected) {
      fallbackWebSpeech();
    } else {
      void fetchPersianDubAudio(speakText)
        .then((blob) => {
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          if (dubBlobCacheRef.current.size >= 40) {
            const firstKey = dubBlobCacheRef.current.keys().next().value;
            if (firstKey) {
              const oldUrl = dubBlobCacheRef.current.get(firstKey);
              if (oldUrl) URL.revokeObjectURL(oldUrl);
              dubBlobCacheRef.current.delete(firstKey);
            }
          }
          dubBlobCacheRef.current.set(speakText, url);
          void playWavUrl(url);
        })
        .catch(() => {
          fallbackWebSpeech();
        });
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [translationMode, video?.id, activeSubtitleCue?.start, parsedActiveCue?.fa, muted, state.isEmergencyStopped, hasPlayableSource]);

  useEffect(() => {
    const cache = dubBlobCacheRef.current;
    return () => {
      stopDubbingAudio();
      for (const u of cache.values()) {
        URL.revokeObjectURL(u);
      }
      cache.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Official YouTube IFrame Player API: TV-mode autoplay, controls=0, anti-pause/anti-seek, Tehran sync
  useEffect(() => {
    if (!hasRealYouTube || !video || !ytHostRef.current || state.isEmergencyStopped) {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    const targetElapsed = Math.max(0, Math.floor(liveElapsedRef.current));
    const currentVideoKey = `${video.id}:${video.embedId}`;

    loadYouTubeIframeApi()
      .then(() => {
        if (cancelled || !ytHostRef.current || !window.YT?.Player) return;

        if (ytPlayerRef.current) {
          try {
            ytPlayerRef.current.destroy();
          } catch {
            // ignore
          }
          ytPlayerRef.current = null;
        }

        ytHostRef.current.innerHTML = '';
        const mountNode = document.createElement('div');
        mountNode.style.width = '100%';
        mountNode.style.height = '100%';
        ytHostRef.current.appendChild(mountNode);

        ytPlayerRef.current = new window.YT.Player(mountNode, {
          videoId: video.embedId,
          playerVars: {
            autoplay: 1,
            mute: userInteractedRef.current && !mutedRef.current ? 0 : 1,
            controls: 0,
            disablekb: 1,
            modestbranding: 1,
            rel: 0,
            iv_load_policy: 3,
            fs: 0,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
            start: targetElapsed,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              try {
                e.target.setVolume(volumeRef.current);
                if (userInteractedRef.current && !mutedRef.current) {
                  e.target.unMute();
                } else {
                  e.target.mute();
                }
                e.target.seekTo(Math.max(0, Math.floor(liveElapsedRef.current)), true);
                e.target.playVideo();

                setTimeout(() => {
                  if (cancelled) return;
                  try {
                    const st = e.target.getPlayerState?.();
                    if (st === 1) {
                      hasStartedPlaybackRef.current = true;
                      setAutoplayBlockedNotice(false);
                      updateStatus('playing');
                      if (
                        !userInteractedRef.current &&
                        triedAutoUnmuteRef.current !== currentVideoKey
                      ) {
                        triedAutoUnmuteRef.current = currentVideoKey;
                        e.target.unMute();
                        e.target.setVolume(volumeRef.current);
                        setTimeout(() => {
                          if (cancelled) return;
                          try {
                            const afterUnmute = e.target.getPlayerState?.();
                            if (afterUnmute === 1 && !e.target.isMuted?.()) {
                              setMuted(false);
                              setAudioBlockedNotice(false);
                            } else {
                              e.target.mute();
                              e.target.playVideo();
                              setMuted(true);
                              setAudioBlockedNotice(true);
                            }
                          } catch {
                            setMuted(true);
                            setAudioBlockedNotice(true);
                          }
                        }, 450);
                      }
                    } else if (st === 3) {
                      updateStatus('buffering');
                    } else {
                      setAutoplayBlockedNotice(true);
                      updateStatus('paused');
                    }
                  } catch {
                    setAutoplayBlockedNotice(true);
                    updateStatus('paused');
                  }
                }, 1400);
              } catch {
                setAutoplayBlockedNotice(true);
                updateStatus('paused');
              }
            },
            onStateChange: (e) => {
              if (cancelled) return;
              if (e.data === 1) {
                hasStartedPlaybackRef.current = true;
                setAutoplayBlockedNotice(false);
                updateStatus('playing');
              } else if (e.data === 3) {
                updateStatus('buffering');
              } else if (e.data === 2) {
                // Real TV behavior: forbid viewer-initiated pause and snap back to live broadcast
                if (hasStartedPlaybackRef.current && !state.isEmergencyStopped) {
                  try {
                    e.target.seekTo(Math.max(0, Math.floor(liveElapsedRef.current)), true);
                    e.target.playVideo();
                  } catch {
                    updateStatus('paused');
                  }
                } else {
                  updateStatus('paused');
                }
              } else if (e.data === 0) {
                // Exact video completion -> automatically fetch and launch next program
                hasStartedPlaybackRef.current = false;
                onRequestRefresh();
              }
            },
            onError: (e) => {
              if (cancelled) return;
              const reasonMap: Record<number, string> = {
                2: 'شناسه ویدئوی YouTube نامعتبر است.',
                5: 'خطای پخش‌کننده HTML5 در مرورگر.',
                100: 'ویدئوی موردنظر حذف شده یا خصوصی است.',
                101: 'قابلیت Embed برای این ویدئو توسط صاحب اثر محدود شده است.',
                150: 'پخش این ویدئو در سایت‌های دیگر مجاز نیست.',
              };
              const msg = reasonMap[e.data] ?? `خطای پخش YouTube (کد ${e.data})`;
              setPlaybackError(msg);
              updateStatus('error');
              if (backendConnected && !reportedErrorIdsRef.current.has(video.id)) {
                reportedErrorIdsRef.current.add(video.id);
                void reportPlaybackError(video.id, msg);
              }
            },
          },
        });
      })
      .catch(() => {
        if (cancelled) return;
        const msg = 'بارگذاری YouTube IFrame API در مرورگر ناموفق بود.';
        setPlaybackError(msg);
        updateStatus('error');
        if (backendConnected && !reportedErrorIdsRef.current.has(video.id)) {
          reportedErrorIdsRef.current.add(video.id);
          void reportPlaybackError(video.id, msg);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasRealYouTube, video?.id, video?.embedId, state.isEmergencyStopped]);

  // Strict live sync for YouTube (prevent drift > 4s)
  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!hasRealYouTube || !p || playerStatus !== 'playing') return;
    try {
      const current = p.getCurrentTime?.() ?? 0;
      if (Math.abs(current - liveElapsedSeconds) > 4) {
        p.seekTo(Math.max(0, Math.floor(liveElapsedSeconds)), true);
      }
    } catch {
      // ignore if player not ready
    }
  }, [hasRealYouTube, liveElapsedSeconds, playerStatus]);

  // Direct stream (MP4/WebM/Ogg) & External HLS autoplay + muted-then-unmute probe
  const htmlMediaSrc = isExternalHls ? state.network.hlsUrl : hasDirectStream && video ? video.url : '';
  const htmlMediaKey = isExternalHls ? `hls:${htmlMediaSrc}` : video ? `direct:${video.id}:${htmlMediaSrc}` : '';
  const isM3u8Src = /\.m3u8(\?|$)/i.test(htmlMediaSrc);

  useEffect(() => {
    if ((!isExternalHls && !hasDirectStream) || !htmlVideoRef.current || !htmlMediaSrc) return;
    const vid = htmlVideoRef.current;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const startPlayback = () => {
      vid.volume = volumeRef.current / 100;
      const shouldStartUnmuted = userInteractedRef.current && !mutedRef.current;
      vid.muted = !shouldStartUnmuted;

      vid
        .play()
        .then(() => {
          hasStartedPlaybackRef.current = true;
          setAutoplayBlockedNotice(false);
          updateStatus('playing');
          if (!shouldStartUnmuted && !userInteractedRef.current) {
            vid.muted = false;
            vid.volume = volumeRef.current / 100;
            vid.play().then(
              () => {
                setMuted(false);
                setAudioBlockedNotice(false);
              },
              () => {
                vid.muted = true;
                void vid.play().catch(() => {});
                setMuted(true);
                setAudioBlockedNotice(true);
              },
            );
          }
        })
        .catch(() => {
          if (shouldStartUnmuted) {
            vid.muted = true;
            setMuted(true);
            vid
              .play()
              .then(() => {
                hasStartedPlaybackRef.current = true;
                setAudioBlockedNotice(true);
                updateStatus('playing');
              })
              .catch(() => {
                setAutoplayBlockedNotice(true);
                updateStatus('paused');
              });
          } else {
            setAutoplayBlockedNotice(true);
            updateStatus('paused');
          }
        });
    };

    if (isM3u8Src && !vid.canPlayType('application/vnd.apple.mpegurl') && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
      hlsRef.current = hls;
      hls.loadSource(htmlMediaSrc);
      hls.attachMedia(vid);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        startPlayback();
      });
      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (data.fatal) {
          const msg = `خطای استریم HLS: ${data.type} (${data.details})`;
          setPlaybackError(msg);
          updateStatus('error');
          if (video && !reportedErrorIdsRef.current.has(video.id)) {
            reportedErrorIdsRef.current.add(video.id);
            void reportPlaybackError(video.id, msg);
          }
        }
      });
    } else {
      vid.src = htmlMediaSrc;
      startPlayback();
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isExternalHls, hasDirectStream, htmlMediaKey]);

  // Silent background retry when a playback error occurs (no technical errors shown to viewers)
  useEffect(() => {
    if (!playbackError || state.isEmergencyStopped) return;
    const t = window.setTimeout(() => {
      onRequestRefresh();
    }, 12_000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playbackError, state.isEmergencyStopped]);

  // Strict drift correction for direct streams synced to central Tehran schedule (> 3s)
  useEffect(() => {
    const vid = htmlVideoRef.current;
    if (!hasDirectStream || !vid || playerStatus !== 'playing') return;
    if (!Number.isFinite(vid.duration) || vid.duration <= 2) return;
    const clampedTarget = Math.min(Math.max(0, liveElapsedSeconds), vid.duration - 0.5);
    if (Math.abs(vid.currentTime - clampedTarget) > 3) {
      performInternalVideoSeek(vid, clampedTarget);
    }
  }, [hasDirectStream, liveElapsedSeconds, playerStatus]);

  // Enable audio/playback without restarting the current live program
  const handleActivateInteraction = () => {
    userInteractedRef.current = true;
    setAutoplayBlockedNotice(false);
    setAudioBlockedNotice(false);
    const nextVol = volumeRef.current > 0 ? volumeRef.current : 85;
    setVolume(nextVol);
    setMuted(false);

    if (hasRealYouTube && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.unMute();
        ytPlayerRef.current.setVolume(nextVol);
        if (ytPlayerRef.current.getPlayerState?.() !== 1) {
          ytPlayerRef.current.seekTo(Math.max(0, Math.floor(liveElapsedRef.current)), true);
        }
        ytPlayerRef.current.playVideo();
      } catch {
        // ignore
      }
    } else if ((isExternalHls || hasDirectStream) && htmlVideoRef.current) {
      const el = htmlVideoRef.current;
      el.muted = false;
      el.volume = nextVol / 100;
      if (hasDirectStream && el.paused) {
        performInternalVideoSeek(el, liveElapsedRef.current);
      }
      void el.play().catch(() => {});
    }
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen?.().catch(() => {});
    } else {
      await document.exitFullscreen?.().catch(() => {});
    }
  };

  // Compute start second once per video so Aparat iframe never restarts on 1s ticks
  const aparatStartRef = useRef<{ id: string; sec: number }>({ id: '', sec: 0 });
  if (video && aparatStartRef.current.id !== video.id) {
    aparatStartRef.current = { id: video.id, sec: Math.max(0, Math.floor(liveElapsedSeconds)) };
  }

  // All 9 verified official Aparat v2 TV-mode parameters
  const aparatEmbedUrl =
    hasRealAparat && video
      ? `https://www.aparat.com/video/video/embed/videohash/${encodeURIComponent(
          video.embedId,
        )}/vt/frame?autoplay=true&muted=true&startTime=${aparatStartRef.current.sec}&titleShow=false&hidePIP=true&hideDownload=true&hideAparatLink=true&hideGoTheater=true&recom=self`
      : '';

  const isStreamLiveBadgeVisible =
    !state.isEmergencyStopped &&
    !playbackError &&
    hasPlayableSource &&
    connectionOk &&
    (playerStatus === 'playing' || playerStatus === 'iframe_loaded');

  return (
    <div
      ref={containerRef}
      onContextMenu={(e) => e.preventDefault()}
      className="relative flex w-full flex-col overflow-hidden rounded-xl border border-[#1B3B66] bg-[#081526] shadow-xl select-none"
    >
      {/* Main 16:9 TV Receiver Viewport */}
      <div className="relative aspect-video w-full overflow-hidden bg-[#081526]">
        {state.isEmergencyStopped ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-6 text-center text-white">
            <AlertTriangle className="h-12 w-12 text-[#E6BE60]" />
            <h3 className="text-xl font-bold">پخش اضطراری شبکه متوقف شده است</h3>
            <p className="max-w-lg text-sm leading-7 text-slate-300">{state.emergencyMessage}</p>
          </div>
        ) : !hasPlayableSource || !video ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center text-white">
            <VideoOff className="h-11 w-11 text-slate-400" />
            <h3 className="text-lg sm:text-xl font-bold">محتوایی برای پخش وجود ندارد</h3>
            <p className="max-w-md text-xs sm:text-sm leading-7 text-slate-300">
              {video
                ? 'برای این آیتم جدول پخش هنوز لینک واقعی و معتبر پخش ثبت نشده است.'
                : state.nextSlot
                  ? `برنامه بعدی: «${state.nextSlot.video.title}» در ساعت ${toPersianDigits(state.nextSlot.startLabel)}`
                  : 'در حال حاضر هیچ منبع ویدئویی فعالی در جدول پخش این ساعت وجود ندارد.'}
            </p>
          </div>
        ) : playbackError ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#081526] px-6 text-center text-white">
            <Loader2 className="h-7 w-7 animate-spin text-white/50" />
            <p className="text-sm font-medium text-slate-200">در حال آماده‌سازی برنامه…</p>
          </div>
        ) : isExternalHls || hasDirectStream ? (
          <>
            {playerStatus === 'loading' && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[#081526]/70">
                <Loader2 className="h-6 w-6 animate-spin text-white/70" />
              </div>
            )}
            <video
              key={htmlMediaKey}
              ref={htmlVideoRef}
              autoPlay
              playsInline
              preload="auto"
              disablePictureInPicture
              disableRemotePlayback
              controlsList="nodownload noplaybackrate nofullscreen noremoteplayback"
              data-live-tv-locked="true"
              className="h-full w-full object-contain pointer-events-none"
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                el.playbackRate = 1;
                if (hasDirectStream && initialDirectSeekDoneRef.current !== htmlMediaKey) {
                  initialDirectSeekDoneRef.current = htmlMediaKey;
                  if (Number.isFinite(el.duration) && el.duration > 2) {
                    performInternalVideoSeek(el, liveElapsedRef.current);
                  }
                }
              }}
              onRateChange={(e) => {
                if (e.currentTarget.playbackRate !== 1) {
                  e.currentTarget.playbackRate = 1;
                }
              }}
              onSeeking={(e) => {
                if ((!hasDirectStream && !isExternalHls) || internalSyncSeekRef.current) return;
                const el = e.currentTarget;
                if (!Number.isFinite(el.duration) || el.duration <= 1) return;
                const expected = Math.min(Math.max(0, liveElapsedRef.current), el.duration - 0.5);
                if (Math.abs(el.currentTime - expected) > 2.5) {
                  performInternalVideoSeek(el, expected);
                }
              }}
              onTimeUpdate={(e) => {
                const el = e.currentTarget;
                if (hasDirectStream && Number.isFinite(el.currentTime)) {
                  setMediaTime(el.currentTime);
                }
                if (!hasDirectStream || internalSyncSeekRef.current) return;
                if (!Number.isFinite(el.duration) || el.duration <= 1) return;
                const expected = Math.min(Math.max(0, liveElapsedRef.current), el.duration - 0.5);
                if (Math.abs(el.currentTime - expected) > 3.5 && !el.paused) {
                  performInternalVideoSeek(el, expected);
                }
              }}
              onPlaying={() => {
                hasStartedPlaybackRef.current = true;
                updateStatus('playing');
              }}
              onWaiting={() => updateStatus('buffering')}
              onPause={(e) => {
                const el = e.currentTarget;
                // Real TV receiver: forbid pausing live broadcast mid-program
                if (!el.ended && hasStartedPlaybackRef.current && !state.isEmergencyStopped) {
                  if (hasDirectStream) {
                    performInternalVideoSeek(el, liveElapsedRef.current);
                  }
                  void el.play().catch(() => {
                    setAutoplayBlockedNotice(true);
                    updateStatus('paused');
                  });
                } else if (!el.ended) {
                  updateStatus('paused');
                }
              }}
              onEnded={() => {
                hasStartedPlaybackRef.current = false;
                onRequestRefresh();
              }}
              onError={() => {
                const msg = isExternalHls
                  ? 'ارتباط با سرور استریم مرکزی (HLS) برقرار نشد.'
                  : 'پخش استریم مستقیم منبع بین‌المللی در مرورگر ناموفق بود.';
                setPlaybackError(msg);
                updateStatus('error');
                if (backendConnected && video && !reportedErrorIdsRef.current.has(video.id)) {
                  reportedErrorIdsRef.current.add(video.id);
                  void reportPlaybackError(video.id, msg);
                }
              }}
            />
            {/* Receiver shield prevents clicks/double-clicks/context menus from pausing or seeking */}
            <div
              onContextMenu={(e) => e.preventDefault()}
              onDoubleClick={(e) => e.preventDefault()}
              onClick={() => {
                if (audioBlockedNotice || autoplayBlockedNotice) handleActivateInteraction();
              }}
              className={`absolute inset-0 z-10 ${
                audioBlockedNotice || autoplayBlockedNotice ? 'cursor-pointer' : 'cursor-default'
              }`}
              aria-hidden="true"
            />
          </>
        ) : hasRealYouTube ? (
          <>
            <div ref={ytHostRef} className="h-full w-full pointer-events-none" />
            {/* Receiver shield blocks YouTube clicks, pause, scrub, restart and context menus */}
            <div
              onContextMenu={(e) => e.preventDefault()}
              onClick={() => {
                if (audioBlockedNotice || autoplayBlockedNotice) handleActivateInteraction();
              }}
              className={`absolute inset-0 z-10 ${
                audioBlockedNotice || autoplayBlockedNotice ? 'cursor-pointer' : 'cursor-default'
              }`}
              aria-hidden="true"
            />
          </>
        ) : hasRealAparat ? (
          <>
            {playerStatus === 'loading' && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[#081526]/80">
                <Loader2 className="h-6 w-6 animate-spin text-white/70" />
              </div>
            )}
            <iframe
              key={`${video.id}-${video.embedId}`}
              src={aparatEmbedUrl}
              title={video.title}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              className="h-full w-full border-0"
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() => {
                updateStatus('iframe_loaded');
                setAudioBlockedNotice(true);
              }}
              onError={() => {
                setPlaybackError('بارگذاری پلیر رسمی آپارات ناموفق بود.');
                updateStatus('error');
                if (backendConnected && !reportedErrorIdsRef.current.has(video.id)) {
                  reportedErrorIdsRef.current.add(video.id);
                  void reportPlaybackError(video.id, 'بارگذاری iframe آپارات ناموفق بود.');
                }
              }}
            />
          </>
        ) : hasExternalEmbed ? (
          <>
            {playerStatus === 'loading' && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[#081526]/80">
                <Loader2 className="h-6 w-6 animate-spin text-white/70" />
              </div>
            )}
            <iframe
              key={`${video.id}-${video.url}`}
              src={video.url}
              title={video.title}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              sandbox="allow-scripts allow-same-origin allow-presentation"
              referrerPolicy="strict-origin-when-cross-origin"
              className="h-full w-full border-0"
              onLoad={() => updateStatus('iframe_loaded')}
              onError={() => {
                const msg = 'بارگذاری منبع Embed خارجی مجاز ناموفق بود.';
                setPlaybackError(msg);
                updateStatus('error');
                if (backendConnected && !reportedErrorIdsRef.current.has(video.id)) {
                  reportedErrorIdsRef.current.add(video.id);
                  void reportPlaybackError(video.id, msg);
                }
              }}
            />
          </>
        ) : null}

        {/* Minimal Corner Live Bug */}
        {isStreamLiveBadgeVisible && (
          <div className="pointer-events-none absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-red-500 animate-pulse" />
            <span>پخش زنده</span>
          </div>
        )}

        {/* Advanced bottom-centered Persian / Bilingual subtitles synced to the live broadcast */}
        {translationEnabled &&
          parsedActiveCue &&
          !state.isEmergencyStopped &&
          !playbackError &&
          hasPlayableSource && (
            <div
              dir="rtl"
              className="pointer-events-none absolute inset-x-3 bottom-2 z-20 flex flex-col items-center gap-1 sm:bottom-3"
            >
              <div className="max-w-[92%] rounded-md bg-black/78 px-2.5 py-1 text-center shadow-sm backdrop-blur-[2px] sm:max-w-[84%] sm:px-3 sm:py-1.5">
                <p className="whitespace-pre-line text-[11px] font-medium leading-4.5 text-white sm:text-xs sm:leading-5">
                  {parsedActiveCue.fa}
                </p>
                {translationMode === 'bilingual' && parsedActiveCue.en && (
                  <p
                    dir="ltr"
                    className="mt-0.5 border-t border-white/15 pt-0.5 font-sans text-[10px] leading-4 text-[#F2D58B] sm:text-[11px]"
                  >
                    {parsedActiveCue.en}
                  </p>
                )}
              </div>
              {translationMode === 'bilingual' && matchedGlossaryTerms.length > 0 && (
                <div className="flex flex-wrap justify-center gap-1.5">
                  {matchedGlossaryTerms.map((term) => (
                    <span
                      key={term.en}
                      className="rounded bg-[#0B1C33]/85 px-2 py-0.5 text-[10px] text-[#F2D58B] border border-[#C9972C]/40"
                    >
                      {term.fa} ({term.en})
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
      </div>

      {/* Strict Minimalist TV Receiver Control Bar — ONLY: Volume Up/Down/Slider, Mute/Unmute, Advanced Translation, Fullscreen */}
      <div className="relative flex items-center justify-between gap-3 bg-[#0E223D] px-3.5 py-2.5 text-white border-t border-white/10 sm:px-4">
        {/* Audio Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          {hasCustomVolumeControl ? (
            <>
              <button
                type="button"
                onClick={toggleMute}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[#C9972C]"
                aria-label={muted ? 'فعال‌سازی مجدد صدا' : 'قطع صدا'}
                title={muted ? 'فعال‌سازی مجدد صدا' : 'قطع صدا'}
              >
                {muted ? <VolumeX className="h-5 w-5 text-[#F2D58B]" /> : <Volume2 className="h-5 w-5" />}
              </button>

              <button
                type="button"
                onClick={() => stepVolume(-10)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[#C9972C]"
                aria-label="کاهش صدا"
                title="کاهش صدا"
              >
                <Volume1 className="h-4 w-4" />
              </button>

              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={muted ? 0 : volume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                aria-label="تنظیم میزان صدا"
                className="h-1.5 w-20 sm:w-28 cursor-pointer accent-[#C9972C]"
              />

              <button
                type="button"
                onClick={() => stepVolume(10)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[#C9972C]"
                aria-label="افزایش صدا"
                title="افزایش صدا"
              >
                <Volume2 className="h-4 w-4" />
              </button>

              <span className="hidden sm:inline font-mono text-[11px] text-slate-300 tabular-nums w-9 text-center">
                {toPersianDigits(muted ? 0 : volume)}٪
              </span>
            </>
          ) : null}
        </div>

        {/* Advanced Translation Selector + Fullscreen */}
        <div className="flex shrink-0 items-center gap-2">
          {translationEnabled &&
            (translationStatus === 'persian_native' || translationStatus === 'unavailable') &&
            translationMessage && (
              <span className="hidden md:inline max-w-[260px] truncate text-[11px] text-[#F2D58B]/90">
                {translationMessage}
              </span>
            )}

          {hasPlayableSource && !state.isEmergencyStopped && (
            <div ref={translationMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setTranslationMenuOpen((open) => !open)}
                aria-expanded={translationMenuOpen}
                aria-haspopup="menu"
                title="انتخاب حالت ترجمه پیشرفته (زیرنویس فارسی، دوزبانه علمی، دوبله صوتی)"
                className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#C9972C] sm:px-3 ${
                  translationEnabled
                    ? 'border-[#C9972C] bg-[#C9972C] text-[#081526] hover:bg-[#E0B04A]'
                    : 'border-white/20 bg-white/5 text-slate-100 hover:bg-white/15 hover:text-white'
                }`}
              >
                {translationEnabled &&
                !localHasCurrentCueCoverage &&
                (translationStatus === 'generating' || translationGenerating) ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : translationMode === 'dub' ? (
                  <AudioLines className={`h-4 w-4 ${dubSpeaking ? 'animate-pulse' : ''}`} />
                ) : translationMode === 'bilingual' ? (
                  <Languages className="h-4 w-4" />
                ) : (
                  <Subtitles className="h-4 w-4" />
                )}
                <span className="whitespace-nowrap">
                  {translationEnabled &&
                  !localHasCurrentCueCoverage &&
                  (translationStatus === 'generating' || translationGenerating)
                    ? 'در حال ترجمه بخش جاری…'
                    : translationMode === 'dub'
                      ? 'دوبله فارسی'
                      : translationMode === 'bilingual'
                        ? 'ترجمه دوزبانه علمی'
                        : 'ترجمه پیشرفته'}
                </span>
                <span
                  className={`hidden sm:inline rounded px-1 py-0.5 text-[10px] font-bold leading-none ${
                    translationEnabled
                      ? 'bg-[#081526]/15 text-[#081526]'
                      : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {translationMode === 'off'
                    ? 'خاموش'
                    : translationMode === 'persian'
                      ? 'فارسی'
                      : translationMode === 'bilingual'
                        ? 'دوزبانه'
                        : 'صوتی'}
                </span>
                <ChevronUp
                  className={`h-3.5 w-3.5 transition-transform ${
                    translationMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {translationMenuOpen && (
                <div
                  role="menu"
                  dir="rtl"
                  className="absolute bottom-full left-0 z-40 mb-2 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-[#1B3B66] bg-[#0B1C33] p-1.5 text-white shadow-2xl"
                >
                  <div className="px-2.5 py-1.5 text-[11px] font-bold text-[#F2D58B] border-b border-white/10 mb-1">
                    سامانه ترجمه پیشرفته زمین‌شناسی
                  </div>

                  {(
                    [
                      {
                        mode: 'persian' as const,
                        label: 'زیرنویس فارسی علمی',
                        desc: 'ترجمه دقیق اصطلاحات زمین‌شناسی و معدن',
                        Icon: Subtitles,
                      },
                      {
                        mode: 'bilingual' as const,
                        label: 'دوزبانه علمی (فارسی + انگلیسی)',
                        desc: 'نمایش متن اصلی انگلیسی و واژه‌نامه تخصصی',
                        Icon: Languages,
                      },
                      {
                        mode: 'dub' as const,
                        label: 'دوبله صوتی هم‌زمان فارسی',
                        desc: 'خوانش صوتی ترجمه همراه کاهش صدای زمینه',
                        Icon: AudioLines,
                      },
                      {
                        mode: 'off' as const,
                        label: 'خاموش',
                        desc: 'پخش برنامه بدون زیرنویس و دوبله',
                        Icon: VolumeX,
                      },
                    ] as const
                  ).map(({ mode, label, desc, Icon }) => {
                    const active = translationMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => handleSelectTranslationMode(mode)}
                        className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-right transition-colors ${
                          active
                            ? 'bg-[#C9972C]/20 text-[#F2D58B]'
                            : 'text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold leading-5">{label}</div>
                          <div className="text-[10px] leading-4 text-slate-400">{desc}</div>
                        </div>
                        {active && <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#F2D58B]" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[#C9972C]"
            aria-label={isFullscreen ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه کردن تلویزیون'}
            title={isFullscreen ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه کردن تلویزیون'}
          >
            {isFullscreen ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile honest translation status note outside video frame */}
      {translationEnabled &&
        (translationStatus === 'persian_native' || translationStatus === 'unavailable') &&
        translationMessage && (
          <div className="border-t border-white/10 bg-[#081526] px-3.5 py-1.5 text-center text-[11px] text-[#F2D58B] md:hidden">
            {translationMessage}
          </div>
        )}
    </div>
  );
}

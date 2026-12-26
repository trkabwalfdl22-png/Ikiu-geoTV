import type {
  BroadcastState,
  NetworkConfig,
  ResolvedScheduleSlot,
  ScheduleSlot,
  VideoItem,
} from './types.ts';

export const TEHRAN_TIMEZONE = 'Asia/Tehran';

export const PERSIAN_WEEKDAYS = [
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنج‌شنبه',
  'جمعه',
  'شنبه',
] as const;

export interface TehranParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sun ... 6 = Sat
  dateKey: string; // YYYY-MM-DD
  timeStr: string; // HH:MM:SS
  persianDateStr: string;
}

const WEEKDAY_EN_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getTehranParts(nowMs: number): TehranParts {
  const date = new Date(nowMs);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TEHRAN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(date);

  const lookup = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '0';

  const year = Number(lookup('year'));
  const month = Number(lookup('month'));
  const day = Number(lookup('day'));
  const rawHour = Number(lookup('hour'));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(lookup('minute'));
  const second = Number(lookup('second'));
  const weekday = WEEKDAY_EN_MAP[lookup('weekday')] ?? 0;

  const pad = (n: number) => String(n).padStart(2, '0');
  const dateKey = `${year}-${pad(month)}-${pad(day)}`;
  const timeStr = `${pad(hour)}:${pad(minute)}:${pad(second)}`;

  let persianDateStr = dateKey;
  try {
    persianDateStr = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: TEHRAN_TIMEZONE,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    persianDateStr = dateKey;
  }

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday,
    dateKey,
    timeStr,
    persianDateStr,
  };
}

export function formatBroadcastMinute(totalMinute: number): string {
  const normalized = ((Math.floor(totalMinute) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDurationPersian(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function toPersianDigits(input: string | number): string {
  const digits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input).replace(/\d/g, (d) => digits[Number(d)] ?? d);
}

/**
 * Shift a YYYY-MM-DD date string by deltaDays without DST issues.
 */
function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function getSlotsForBroadcastDay(
  allSlots: ScheduleSlot[],
  videosMap: Map<string, VideoItem>,
  dayOfWeek: number,
  dateKey: string,
  currentSecondOfBroadcastDay: number | null,
  strictDedicatedOnly = false,
): ResolvedScheduleSlot[] {
  const specialSlots = allSlots.filter(
    (s) => s.isSpecial && s.specialDate === dateKey,
  );
  const sourceSlots =
    specialSlots.length > 0
      ? specialSlots
      : allSlots.filter((s) => !s.isSpecial && s.dayOfWeek === dayOfWeek);

  const sorted = [...sourceSlots].sort((a, b) => {
    const aStart = a.startSecondOfDay ?? a.startMinute * 60;
    const bStart = b.startSecondOfDay ?? b.startMinute * 60;
    return aStart - bStart || a.order - b.order;
  });

  const resolved: ResolvedScheduleSlot[] = [];
  for (const slot of sorted) {
    const video = videosMap.get(slot.videoId);
    if (!video || video.licenseStatus !== 'approved' || video.publishStatus === 'disabled') {
      continue;
    }
    if (strictDedicatedOnly && video.source !== 'direct') {
      continue;
    }
    const startSec = slot.startSecondOfDay ?? slot.startMinute * 60;
    const endSec = startSec + Math.max(1, slot.durationSeconds);
    const startMinute = Math.floor(startSec / 60);
    const endMinute = Math.floor(endSec / 60);

    let status: 'past' | 'live' | 'upcoming' = 'upcoming';
    if (currentSecondOfBroadcastDay !== null) {
      if (currentSecondOfBroadcastDay >= endSec) {
        status = 'past';
      } else if (currentSecondOfBroadcastDay >= startSec && currentSecondOfBroadcastDay < endSec) {
        status = 'live';
      } else {
        status = 'upcoming';
      }
    }

    resolved.push({
      slot,
      video,
      startLabel: formatBroadcastMinute(startMinute),
      endLabel: formatBroadcastMinute(endMinute),
      startMinute,
      endMinute,
      status,
    });
  }

  return resolved;
}

export function computeBroadcastState(
  nowMs: number,
  videos: VideoItem[],
  slots: ScheduleSlot[],
  network: NetworkConfig,
): BroadcastState {
  const tehran = getTehranParts(nowMs);
  const startHour = network.startHour;
  const endHour = network.endHour;
  const is24Hours = startHour === 0 && (endHour === 24 || endHour === 0);

  const currentSecondOfDay = tehran.hour * 3600 + tehran.minute * 60 + tehran.second;
  const openSec = startHour * 3600;
  const closeSecNextDay = is24Hours ? 24 * 3600 : (24 + endHour) * 3600;

  // Off-air applies only when a restricted daily window is configured; 24/7 mode is always on air
  const isOffAir = is24Hours ? false : tehran.hour >= endHour && tehran.hour < startHour;

  // For legacy split-midnight windows (e.g. 07:00-01:00), 00:xx belongs to the previous broadcast day
  const isAfterMidnightOnAir = !is24Hours && tehran.hour < endHour;
  const broadcastDayOfWeek = isAfterMidnightOnAir ? (tehran.weekday + 6) % 7 : tehran.weekday;
  const broadcastDateKey = isAfterMidnightOnAir ? shiftDateKey(tehran.dateKey, -1) : tehran.dateKey;
  const broadcastSecondOfDay = isAfterMidnightOnAir
    ? currentSecondOfDay + 24 * 3600
    : currentSecondOfDay;

  let secondsUntilOpen = 0;
  let secondsUntilClose = 0;

  if (isOffAir) {
    secondsUntilOpen = Math.max(0, openSec - currentSecondOfDay);
  } else {
    secondsUntilClose = Math.max(0, closeSecNextDay - broadcastSecondOfDay);
  }

  const videosMap = new Map<string, VideoItem>();
  for (const v of videos) {
    videosMap.set(v.id, v);
  }

  const strictDedicated = Boolean(
    network.strictDedicatedPlayer && network.streamMode !== 'external_hls',
  );

  const todaySchedule = getSlotsForBroadcastDay(
    slots,
    videosMap,
    broadcastDayOfWeek,
    broadcastDateKey,
    isOffAir ? null : broadcastSecondOfDay,
    strictDedicated,
  );

  let currentSlot: ResolvedScheduleSlot | null = null;
  let currentVideo: VideoItem | null = null;
  let isFallbackActive = false;
  let elapsedSeconds = 0;
  let remainingSeconds = 0;
  let progressPercent = 0;
  let nextSlot: ResolvedScheduleSlot | null = null;
  let nextVideo: VideoItem | null = null;

  if (!isOffAir && !network.emergencyStop) {
    const liveIdx = todaySchedule.findIndex((s) => s.status === 'live');
    if (liveIdx >= 0) {
      currentSlot = todaySchedule[liveIdx];
      currentVideo = currentSlot.video;
      const startSec = currentSlot.slot.startSecondOfDay ?? currentSlot.slot.startMinute * 60;
      const dur = Math.max(1, currentSlot.slot.durationSeconds);
      elapsedSeconds = Math.max(0, Math.min(dur, broadcastSecondOfDay - startSec));
      remainingSeconds = Math.max(0, dur - elapsedSeconds);
      progressPercent = Math.min(100, Math.max(0, (elapsedSeconds / dur) * 100));
      nextSlot = todaySchedule[liveIdx + 1] ?? null;
      nextVideo = nextSlot?.video ?? null;
    } else {
      // Gap in schedule: pick next upcoming slot, and activate fallback if configured
      const upcoming = todaySchedule.find((s) => s.status === 'upcoming') ?? null;
      nextSlot = upcoming;
      nextVideo = upcoming?.video ?? null;

      if (network.fallbackPolicy === 'play_fallback' && network.fallbackVideoId) {
        const fb = videosMap.get(network.fallbackVideoId);
        if (fb && fb.licenseStatus === 'approved' && fb.publishStatus !== 'disabled') {
          currentVideo = fb;
          isFallbackActive = true;
          const dur = Math.max(60, fb.durationSeconds);
          elapsedSeconds = broadcastSecondOfDay % dur;
          remainingSeconds = dur - elapsedSeconds;
          progressPercent = (elapsedSeconds / dur) * 100;
        }
      }
    }
  } else {
    nextSlot = todaySchedule[0] ?? null;
    nextVideo = nextSlot?.video ?? null;
  }

  return {
    serverNowMs: nowMs,
    timezone: TEHRAN_TIMEZONE,
    tehranTimeStr: tehran.timeStr,
    tehranDateStr: tehran.persianDateStr,
    tehranWeekday: tehran.weekday,
    tehranWeekdayName: PERSIAN_WEEKDAYS[tehran.weekday],
    broadcastDayOfWeek,
    broadcastDateKey,
    isOffAir,
    isEmergencyStopped: network.emergencyStop,
    emergencyMessage: network.emergencyMessage,
    secondsUntilOpen,
    secondsUntilClose,
    currentSlot,
    currentVideo,
    isFallbackActive,
    elapsedSeconds,
    remainingSeconds,
    progressPercent,
    nextSlot,
    nextVideo,
    todaySchedule,
    network: {
      officialName: network.officialName,
      englishName: network.englishName,
      shortName: network.shortName,
      startHour: network.startHour,
      endHour: network.endHour,
      offAirHeadline: network.offAirHeadline,
      offAirSubtitle: network.offAirSubtitle,
      offAirNotice: network.offAirNotice,
      fallbackPolicy: network.fallbackPolicy,
      logoDataUrl: network.logoDataUrl,
      streamMode: network.streamMode,
      hlsUrl: network.hlsUrl,
    },
  };
}

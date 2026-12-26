import type {
  AdminUserPublic,
  BroadcastState,
  ExternalEmbedCheckResult,
  InternationalSource,
  MediaSearchResult,
  MediaValidationResult,
  NetworkConfig,
  PlaybackErrorLog,
  ResolvedScheduleSlot,
  ScheduleSlot,
  VideoItem,
  ContactMessage,
  DiscoveryCandidate,
  DiscoveryState,
  TranslationResponse,
} from '../../shared/types.ts';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

export function getApiBaseUrl(): string {
  return API_BASE_URL;
}

export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

let memoryAdminToken: string | null = null;

export function setAdminToken(token: string | null): void {
  memoryAdminToken = token;
}

export function getAdminToken(): string | null {
  return memoryAdminToken;
}

async function fetchJson<T>(url: string, options: RequestInit = {}, auth = false): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (auth && memoryAdminToken) {
    headers.set('Authorization', `Bearer ${memoryAdminToken}`);
  }
  const res = await fetch(apiUrl(url), { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg =
      typeof data?.error === 'string' ? data.error : `خطا در ارتباط با سرور (${res.status})`;
    const err = new Error(errMsg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export async function fetchBroadcastNow(): Promise<BroadcastState> {
  return fetchJson<BroadcastState>('/api/broadcast/now');
}

export interface WeekScheduleResponse {
  serverNowMs: number;
  todayDateKey: string;
  todayWeekday: number;
  days: Record<number, ResolvedScheduleSlot[]>;
  specials: Record<string, ResolvedScheduleSlot[]>;
}

export async function fetchWeekSchedule(): Promise<WeekScheduleResponse> {
  return fetchJson<WeekScheduleResponse>('/api/schedule/week');
}

export async function fetchArchive(params: {
  q?: string;
  category?: string;
  lang?: number;
}): Promise<{ items: VideoItem[] }> {
  const sp = new URLSearchParams();
  if (params.q) sp.set('q', params.q);
  if (params.category && params.category !== 'همه دسته‌بندی‌ها') sp.set('category', params.category);
  if (params.lang) sp.set('lang', String(params.lang));
  return fetchJson<{ items: VideoItem[] }>(`/api/archive?${sp.toString()}`);
}

export async function reportPlaybackError(videoId: string, reason: string): Promise<void> {
  try {
    await fetchJson('/api/playback/error', {
      method: 'POST',
      body: JSON.stringify({ videoId, reason }),
    });
  } catch {
    // Non-blocking error telemetry
  }
}

export async function submitContact(payload: {
  name: string;
  email: string;
  subject: string;
  message: string;
}): Promise<void> {
  await fetchJson('/api/contact', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// Auth
export async function fetchAuthStatus(): Promise<{ needsSetup: boolean }> {
  return fetchJson('/api/auth/status');
}

export async function setupInitialAdmin(payload: {
  username: string;
  displayName: string;
  password: string;
}): Promise<{ token: string; user: AdminUserPublic }> {
  return fetchJson('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function loginAdmin(payload: {
  username: string;
  password: string;
}): Promise<{ token: string; user: AdminUserPublic }> {
  return fetchJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// Admin API
export interface AdminOverviewResponse {
  broadcast: BroadcastState;
  stats: {
    totalVideos: number;
    approvedVideos: number;
    pendingVideos: number;
    scheduledSlotsCount: number;
    unresolvedErrors: number;
    contactCount: number;
  };
  network: NetworkConfig;
  errorLogs: PlaybackErrorLog[];
  contactMessages: ContactMessage[];
}

export async function fetchAdminOverview(): Promise<AdminOverviewResponse> {
  return fetchJson('/api/admin/overview', {}, true);
}

export async function fetchAdminVideos(): Promise<{ videos: VideoItem[] }> {
  return fetchJson('/api/admin/videos', {}, true);
}

export async function createAdminVideo(payload: Partial<VideoItem>): Promise<{ video: VideoItem }> {
  return fetchJson(
    '/api/admin/videos',
    { method: 'POST', body: JSON.stringify(payload) },
    true,
  );
}

export async function updateAdminVideo(
  id: string,
  payload: Partial<VideoItem>,
): Promise<{ video: VideoItem }> {
  return fetchJson(
    `/api/admin/videos/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    true,
  );
}

export async function deleteAdminVideo(id: string): Promise<void> {
  await fetchJson(`/api/admin/videos/${encodeURIComponent(id)}`, { method: 'DELETE' }, true);
}

export async function searchAdminMedia(
  source: 'youtube' | 'aparat',
  q: string,
): Promise<{ results: MediaSearchResult[]; configured: boolean; notice?: string }> {
  const sp = new URLSearchParams({ source, q });
  return fetchJson(`/api/admin/media/search?${sp.toString()}`, {}, true);
}

export async function validateAdminMediaUrl(
  url: string,
  source?: 'youtube' | 'aparat',
): Promise<MediaValidationResult> {
  return fetchJson(
    '/api/admin/media/validate',
    { method: 'POST', body: JSON.stringify({ url, source }) },
    true,
  );
}

export async function fetchAdminSchedule(): Promise<{ slots: ScheduleSlot[] }> {
  return fetchJson('/api/admin/schedule', {}, true);
}

export async function createAdminSlot(payload: {
  dayOfWeek: number;
  startMinute: number;
  durationSeconds: number;
  videoId: string;
  isSpecial?: boolean;
  specialDate?: string;
  fallbackVideoId?: string;
}): Promise<{ slot: ScheduleSlot }> {
  return fetchJson(
    '/api/admin/schedule',
    { method: 'POST', body: JSON.stringify(payload) },
    true,
  );
}

export async function updateAdminSlot(
  id: string,
  payload: Partial<ScheduleSlot>,
): Promise<{ slot: ScheduleSlot }> {
  return fetchJson(
    `/api/admin/schedule/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    true,
  );
}

export async function deleteAdminSlot(id: string): Promise<void> {
  await fetchJson(`/api/admin/schedule/${encodeURIComponent(id)}`, { method: 'DELETE' }, true);
}

export async function copyScheduleDay(fromDay: number, toDay: number): Promise<{ copied: number }> {
  return fetchJson(
    '/api/admin/schedule/copy-day',
    { method: 'POST', body: JSON.stringify({ fromDay, toDay }) },
    true,
  );
}

export async function updateAdminNetwork(
  payload: Partial<NetworkConfig>,
): Promise<{ network: NetworkConfig }> {
  return fetchJson(
    '/api/admin/network',
    { method: 'PATCH', body: JSON.stringify(payload) },
    true,
  );
}

export async function resolvePlaybackError(id: string): Promise<void> {
  await fetchJson(`/api/admin/errors/${encodeURIComponent(id)}/resolve`, { method: 'POST' }, true);
}

export async function fetchAdminUsers(): Promise<{ users: AdminUserPublic[] }> {
  return fetchJson('/api/admin/users', {}, true);
}

export async function createAdminUser(payload: {
  username: string;
  displayName: string;
  password: string;
  role: 'super_admin' | 'editor' | 'scheduler';
}): Promise<{ user: AdminUserPublic }> {
  return fetchJson('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) }, true);
}

export async function updateAdminUser(
  id: string,
  payload: { role?: string; active?: boolean; displayName?: string; newPassword?: string },
): Promise<{ user: AdminUserPublic }> {
  return fetchJson(
    `/api/admin/users/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    true,
  );
}

export async function deleteAdminUser(id: string): Promise<void> {
  await fetchJson(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }, true);
}

// International Sources & Subtitles
export async function fetchAdminSources(): Promise<{ sources: InternationalSource[] }> {
  return fetchJson('/api/admin/sources', {}, true);
}

export async function createAdminSource(
  payload: Partial<InternationalSource>,
): Promise<{ source: InternationalSource }> {
  return fetchJson('/api/admin/sources', { method: 'POST', body: JSON.stringify(payload) }, true);
}

export async function updateAdminSource(
  id: string,
  payload: Partial<InternationalSource>,
): Promise<{ source: InternationalSource }> {
  return fetchJson(
    `/api/admin/sources/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    true,
  );
}

export async function deleteAdminSource(id: string): Promise<void> {
  await fetchJson(`/api/admin/sources/${encodeURIComponent(id)}`, { method: 'DELETE' }, true);
}

export async function checkExternalEmbed(url: string): Promise<ExternalEmbedCheckResult> {
  return fetchJson('/api/admin/sources/check', { method: 'POST', body: JSON.stringify({ url }) }, true);
}

export async function discoverOpenVideos(
  q: string,
): Promise<{ results: MediaSearchResult[]; notice?: string }> {
  return fetchJson(`/api/admin/sources/discover?q=${encodeURIComponent(q)}`, {}, true);
}

export async function translateVideoSubtitles(payload: {
  videoId?: string;
  videoTitle?: string;
  sourceLanguage?: string;
  sourceSubtitles: string;
}): Promise<{ vtt: string; model: string }> {
  return fetchJson(
    '/api/admin/subtitles/translate',
    { method: 'POST', body: JSON.stringify(payload) },
    true,
  );
}

export async function ensureBroadcastSubtitles(
  videoId: string,
  offsetSeconds: number,
): Promise<TranslationResponse> {
  return fetchJson<TranslationResponse>('/api/broadcast/subtitles/ensure', {
    method: 'POST',
    body: JSON.stringify({ videoId, offsetSeconds }),
  });
}

export async function fetchPersianDubAudio(text: string): Promise<Blob> {
  const res = await fetch(apiUrl('/api/broadcast/tts'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    throw new Error(`TTS error ${res.status}`);
  }
  return res.blob();
}

export async function autoGenerateVideoSubtitles(
  videoId: string,
  force = false,
): Promise<{ ok: boolean; started: boolean; generating: boolean; message: string }> {
  return fetchJson(
    '/api/admin/subtitles/auto-generate',
    { method: 'POST', body: JSON.stringify({ videoId, force }) },
    true,
  );
}

export async function fetchAdminDiscovery(): Promise<{
  candidates: DiscoveryCandidate[];
  state: DiscoveryState;
  running: boolean;
}> {
  return fetchJson('/api/admin/discovery', {}, true);
}

export async function runAdminDiscovery(): Promise<{
  ok: boolean;
  addedCount: number;
  candidates: DiscoveryCandidate[];
  state: DiscoveryState;
}> {
  return fetchJson('/api/admin/discovery/run', { method: 'POST' }, true);
}

export async function approveDiscoveryCandidate(
  id: string,
  payload: { licenseApproved: boolean; licenseNotes?: string },
): Promise<{ ok: boolean; candidate: DiscoveryCandidate }> {
  return fetchJson(
    `/api/admin/discovery/${encodeURIComponent(id)}/approve`,
    { method: 'POST', body: JSON.stringify(payload) },
    true,
  );
}

export async function rejectDiscoveryCandidate(
  id: string,
): Promise<{ ok: boolean; candidate: DiscoveryCandidate }> {
  return fetchJson(
    `/api/admin/discovery/${encodeURIComponent(id)}/reject`,
    { method: 'POST' },
    true,
  );
}

export async function generateSmartSchedule(
  mode: 'day' | 'week',
  dayOfWeek?: number,
): Promise<{ ok: boolean; generatedCount: number; mode: 'day' | 'week' }> {
  return fetchJson(
    '/api/admin/schedule/generate',
    { method: 'POST', body: JSON.stringify({ mode, dayOfWeek }) },
    true,
  );
}

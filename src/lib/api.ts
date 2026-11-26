import type {
  AiJobAnalysis,
  AppSettings,
  AuthSessionResponse,
  FetchRunProgress,
  JobRecord,
  ProfileData,
  SavedSearchConfig,
  SourceAvailability,
  SourceRunLogEntry,
  SponsorMatchResult,
} from '../shared/types';

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'JobDeck',
      ...(init?.headers || {}),
    },
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text || `Request failed with status ${res.status}` };
  }

  if (!res.ok) {
    throw new ApiError(
      String(json.error || `Request failed (${res.status})`),
      res.status,
      json.code ? String(json.code) : undefined
    );
  }
  return json as T;
}

export interface BootstrapPayload {
  demoMode: boolean;
  settings: AppSettings;
  profile: ProfileData;
  jobs: JobRecord[];
  savedSearches: SavedSearchConfig[];
  sourceLogs: SourceRunLogEntry[];
  sourceAvailability: SourceAvailability[];
  fetchProgress: FetchRunProgress | null;
  sponsorMeta: {
    totalCount: number;
    filename: string;
    uploadedAt: string | null;
  };
  sponsorMatches: Record<string, SponsorMatchResult>;
}

export const CV_DOWNLOAD_URL = '/api/profile/cv/download';

export const api = {
  getSession: () => request<AuthSessionResponse>('/api/auth/session'),
  setupPassword: (password: string) =>
    request<{ ok: boolean; authenticated: boolean }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  login: (password: string) =>
    request<{ ok: boolean; authenticated: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  bootstrap: () => request<BootstrapPayload>('/api/bootstrap'),
  saveProfile: (profile: ProfileData) =>
    request<{ profile: ProfileData }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(profile),
    }),
  uploadCvFile: (payload: { filename: string; mimeType?: string; dataBase64: string }) =>
    request<{ profile: ProfileData }>('/api/profile/cv', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  saveSettings: (settings: AppSettings) =>
    request<{ settings: AppSettings; sourceAvailability?: SourceAvailability[] }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  getAiAnalyses: () => request<{ analyses: Record<number, AiJobAnalysis> }>('/api/ai/analyses'),
  analyseJobWithAi: (jobId: number) =>
    request<{ analysis: AiJobAnalysis }>(`/api/jobs/${jobId}/ai-analysis`, { method: 'POST', body: '{}' }),
  testLlm: (cfg: { baseUrl: string; model: string; timeoutSeconds: number }) =>
    request<{ ok: boolean; message: string; models?: string[]; sample?: string; seconds?: number }>('/api/llm/test', {
      method: 'POST',
      body: JSON.stringify(cfg),
    }),

  saveSearch: (search: SavedSearchConfig) =>
    request<{ search: SavedSearchConfig }>('/api/searches', {
      method: 'POST',
      body: JSON.stringify(search),
    }),
  deleteSearch: (id: string) =>
    request<{ ok: boolean }>(`/api/searches/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getFetchSources: () =>
    request<{
      sources: SourceAvailability[];
      progress: FetchRunProgress | null;
      logs: SourceRunLogEntry[];
    }>('/api/fetch/sources'),
  runJobSearch: (searchId?: string) =>
    request<{ progress: FetchRunProgress }>('/api/fetch/run', {
      method: 'POST',
      body: JSON.stringify(searchId ? { searchId } : {}),
    }),
  getFetchStatus: () =>
    request<{ progress: FetchRunProgress | null; logs: SourceRunLogEntry[] }>('/api/fetch/status'),
  continueFetchVerification: (token: string) =>
    request<{
      status: 'ok' | 'still_challenged' | 'invalid';
      source?: string;
      fetched?: number;
      added?: number;
      duplicates?: number;
      error?: string;
      progress: FetchRunProgress | null;
    }>(`/api/fetch/verification/${encodeURIComponent(token)}/continue`, { method: 'POST' }),
  skipFetchVerification: (token: string, snoozeToday = false) =>
    request<{
      status: 'ok' | 'invalid';
      source?: import('../shared/types').FetchSourceId;
      snoozedUntil?: string | null;
      settings?: AppSettings;
      error?: string;
      progress: FetchRunProgress | null;
    }>(`/api/fetch/verification/${encodeURIComponent(token)}/skip`, {
      method: 'POST',
      body: JSON.stringify({ snoozeToday }),
    }),
  retryFetchSource: (source: import('../shared/types').FetchSourceId) =>
    request<{ progress: FetchRunProgress; settings: AppSettings }>('/api/fetch/retry-source', {
      method: 'POST',
      body: JSON.stringify({ source }),
    }),

  fetchJobUrl: (url: string, unsnooze = false) =>
    request<{
      status?: 'ok' | 'needs_verification' | 'fallback';
      ok: boolean;
      fallbackRequired?: boolean;
      snoozedHost?: string;
      error?: string;
      host?: string;
      reason?: string;
      sessionToken?: string;
      viewerPath?: string;
      expiresAt?: string;
      data?: {
        title: string;
        company: string;
        location: string;
        salaryRaw: string;
        closingDate: string;
        description: string;
      };
    }>('/api/jobs/fetch-url', {
      method: 'POST',
      body: JSON.stringify({ url, unsnooze }),
    }),

  continueVerificationSession: (token: string) =>
    request<{
      status: 'ok' | 'still_challenged' | 'invalid';
      ok: boolean;
      error?: string;
      fallbackRequired?: boolean;
      host?: string;
      rememberedChallengeHosts?: string[];
      data?: {
        title: string;
        company: string;
        location: string;
        salaryRaw: string;
        closingDate: string;
        description: string;
      };
    }>(`/api/browser/session/${encodeURIComponent(token)}/continue`, {
      method: 'POST',
    }),

  cancelVerificationSession: (token: string, options?: { snoozeToday?: boolean; host?: string }) =>
    request<{ ok: boolean; settings?: AppSettings }>(
      `/api/browser/session/${encodeURIComponent(token)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify(options || {}),
      }
    ),

  getBrowserStatus: () => request<import('../shared/types').BrowserRuntimeStatus>('/api/browser/status'),

  resetBrowserProfile: () =>
    request<{ ok: boolean }>('/api/browser/reset-profile', { method: 'POST' }),

  createJob: (
    payload: Omit<JobRecord, 'id' | 'createdAt' | 'updatedAt' | 'otherSources' | 'postedAt' | 'isNew'>
  ) =>
    request<{ job: JobRecord; sponsorMatches: Record<string, SponsorMatchResult> }>('/api/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateJob: (id: number, payload: Partial<JobRecord>) =>
    request<{ job: JobRecord; sponsorMatches: Record<string, SponsorMatchResult> }>(`/api/jobs/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  markJobViewed: (id: number) =>
    request<{ job: JobRecord }>(`/api/jobs/${id}/viewed`, { method: 'POST' }),

  deleteJob: (id: number) => request<{ ok: boolean }>(`/api/jobs/${id}`, { method: 'DELETE' }),

  uploadSponsorsChunk: (payload: {
    mode: 'replace' | 'append';
    filename: string;
    rows: Array<{
      organisationName: string;
      normalizedName: string;
      townCity: string;
      county: string;
      typeRating: string;
      route: string;
    }>;
  }) =>
    request<{ ok: boolean; totalCount: number }>('/api/sponsors/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  searchSponsors: (q: string) =>
    request<{
      results: Array<{
        organisationName: string;
        townCity: string;
        county: string;
        typeRating: string;
        route: string;
      }>;
    }>(`/api/sponsors/search?q=${encodeURIComponent(q)}`),

  clearSponsors: () => request<{ ok: boolean }>('/api/sponsors', { method: 'DELETE' }),
};

import type {
  CivicOverview,
  CivicSettlementDetail,
  CivilizationChronicleQuery,
  HabitationView,
  Overview,
  PersonDetail,
  WorldChronicle,
  WorldData
} from '../src/core/contracts.js';
import type { WeatherState } from '../src/core/weather.js';

export interface SaveMeta {
  tick: number;
  seed: number;
  savedAt: string;
  bytes: number;
}

export interface Health {
  ok: true;
  tick: number;
  revision: number;
  population: number;
  restoredFromSave: boolean;
  persistence: boolean;
}

export interface StepResponse {
  ok: true;
  advanced: number;
  elapsedMs: number;
  saved: SaveMeta | null;
  saveError: string | null;
  state: Overview;
}

export interface SaveResponse {
  ok: true;
  saved: SaveMeta;
}

export interface ResetResponse {
  ok: true;
  state: Overview;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  // Only reads are retried. A write such as /api/step must never run twice.
  const canRetry = (init?.method ?? 'GET').toUpperCase() === 'GET';
  let response: Response;
  for (let attempt = 0; ; attempt += 1) {
    try {
      response = await fetch(url, {
        ...init,
        headers: { ...(init?.body ? { 'content-type': 'application/json' } : {}), ...init?.headers }
      });
      break;
    } catch {
      if (!canRetry || attempt >= 2) {
        throw new Error(
          '连不上本地世界服务。请重新双击「2-启动课堂展示.cmd」，等出现“已经启动”后再点“再试一次”。'
        );
      }
      await new Promise((resolve) => window.setTimeout(resolve, attempt === 0 ? 250 : 700));
    }
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    if (!response.ok) throw new Error(`服务返回 ${response.status}`);
    throw new Error('服务返回了无法读取的响应');
  }
  if (!response.ok) {
    const message = (payload as { error?: string } | null)?.error;
    throw new Error(message || `请求失败（${response.status}）`);
  }
  return payload as T;
}

export const api = {
  health: () => request<Health>('/api/health'),
  state: () => request<Overview>('/api/state'),
  weather: () => request<WeatherState>('/api/weather'),
  world: () => request<WorldData>('/api/world'),
  person: (id: string) => request<PersonDetail>(`/api/person/${encodeURIComponent(id)}`),
  civic: () => request<CivicOverview>('/api/civic'),
  civicDetail: (id: string) => request<CivicSettlementDetail>(`/api/civic/${encodeURIComponent(id)}`),
  habitation: () => request<HabitationView>('/api/habitation'),
  getChronicle: (query: CivilizationChronicleQuery = {}) => {
    const search = new URLSearchParams();
    if (query.year !== undefined) search.set('year', String(query.year));
    if (query.volume !== undefined) search.set('volume', query.volume);
    if (query.q !== undefined) search.set('q', query.q);
    if (query.page !== undefined) search.set('page', String(query.page));
    const suffix = search.size > 0 ? `?${search.toString()}` : '';
    return request<WorldChronicle>(`/api/chronicle${suffix}`);
  },
  step: (ticks: number, options?: { autosave?: boolean }) =>
    request<StepResponse>('/api/step', {
      method: 'POST',
      body: JSON.stringify(options?.autosave === false ? { ticks, autosave: false } : { ticks })
    }),
  reset: (seed?: number) =>
    request<ResetResponse>('/api/reset', {
      method: 'POST',
      body: JSON.stringify(seed === undefined ? {} : { seed })
    }),
  save: () => request<SaveResponse>('/api/save', { method: 'POST', body: '{}' })
};

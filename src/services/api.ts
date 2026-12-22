import {
  ATTRIBUTE_LABELS,
  type AttributeKey,
  RARITY_COLORS,
  type LootItem,
  type PlayerState,
  type QuestDefinition,
  type RarityTier,
} from '../game/data.ts';

export const API_BASE_URL = 'https://sidequest-api-beatshredder.fly.dev';
export const GOOGLE_CLIENT_ID =
  '707129968275-obudsli6qfmojo1qtavm735sv0fd7pvu.apps.googleusercontent.com';

const JWT_STORAGE_KEY = 'errant_realm_jwt';
const DEFAULT_TIMEOUT_MS = 12000;
const HEALTH_TIMEOUT_MS = 15000;

export interface ApiHealthResponse {
  ok: boolean;
  dbConfigured?: boolean;
  dbConnected?: boolean;
  googleAuthConfigured?: boolean;
  jwtConfigured?: boolean;
  aiConfigured?: boolean;
}

export interface ApiAuthResponse {
  token: string;
  user?: Record<string, unknown>;
}

export interface ApiWorldResponse {
  banner: string;
  isEvent: boolean;
  title?: string;
}

export interface ApiTavernResponse {
  greeting?: string;
  rumors?: string[];
  line?: string;
}

export interface ApiQuestsResponse {
  board: QuestDefinition[];
  active: Array<QuestDefinition & { status?: string }>;
}

export interface ApiAcceptResult {
  ok: boolean;
  status: number;
  quest?: QuestDefinition;
  message?: string;
}

export interface ApiNearbyPlace {
  name: string;
  type?: string;
  distanceMeters?: number;
  lat?: number;
  lng?: number;
}

export class ApiAuthError extends Error {
  constructor(message = 'Unauthorized') {
    super(message);
    this.name = 'ApiAuthError';
  }
}

export function getStoredJwt(): string | null {
  try {
    return window.localStorage.getItem(JWT_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredJwt(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(JWT_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(JWT_STORAGE_KEY);
    }
  } catch {
    // localStorage may be blocked in restricted iframes
  }
}

function logApi(method: string, path: string, status: number | string, detail?: string): void {
  const suffix = detail ? ` — ${detail}` : '';
  console.log(`[ErrantRealm] ${method} ${path} -> ${status}${suffix}`);
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    auth?: boolean;
    timeoutMs?: number;
    onUnauthorized?: () => void;
  } = {}
): Promise<T> {
  const method = options.method ?? 'GET';
  const auth = options.auth ?? true;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (auth) {
    const token = getStoredJwt();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    logApi(method, path, res.status);

    if (res.status === 401 && auth) {
      setStoredJwt(null);
      options.onUnauthorized?.();
      throw new ApiAuthError('Session expired (401)');
    }

    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const errBody = await res.json();
        if (errBody && typeof errBody.error === 'string') msg = errBody.error;
        else if (errBody && typeof errBody.message === 'string') msg = errBody.message;
      } catch {
        // non-JSON error body
      }
      throw new Error(msg);
    }

    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiAuthError) throw err;
    const reason =
      err instanceof DOMException && err.name === 'AbortError'
        ? `timeout after ${timeoutMs}ms`
        : err instanceof Error
          ? err.message
          : String(err);
    logApi(method, path, 'ERR', reason);
    throw err instanceof Error ? err : new Error(reason);
  } finally {
    window.clearTimeout(timer);
  }
}

// --- Response normalization helpers (defensive against slight shape variations) ---

function toAttr(raw: unknown): AttributeKey {
  const s = String(raw ?? 'strength').toLowerCase();
  if (s.includes('int') || s.includes('wis') || s.includes('arc') || s.includes('mind')) {
    return 'intellect';
  }
  if (s.includes('cha') || s.includes('soc') || s.includes('pers')) {
    return 'charisma';
  }
  return 'strength';
}

function toRarity(raw: unknown): RarityTier {
  const s = String(raw ?? 'common').toLowerCase();
  if (s.includes('legend') || s.includes('myth')) return 'Legendary';
  if (s.includes('relic') || s.includes('epic')) return 'Relic';
  if (s.includes('rare')) return 'Rare';
  if (s.includes('uncommon')) return 'Uncommon';
  return 'Common';
}

function normalizeQuest(raw: Record<string, unknown>, idx: number): QuestDefinition {
  const attribute = toAttr(raw.attribute ?? raw.stat ?? raw.category ?? raw.type);
  const diffRaw = Number(raw.difficulty ?? raw.tier ?? 2);
  const difficulty = Math.max(1, Math.min(5, Number.isFinite(diffRaw) ? Math.round(diffRaw) : 2)) as
    | 1
    | 2
    | 3
    | 4
    | 5;
  const xpRaw = Number(raw.xp ?? raw.xpReward ?? raw.xp_reward ?? raw.rewardXp ?? 100);
  const variants: QuestDefinition['parchmentVariant'][] = [
    'aged',
    'guild',
    'royal',
    'arcane',
    'crimson',
    'charred',
  ];
  return {
    id: String(raw.id ?? raw.questId ?? raw.quest_id ?? `api-quest-${idx}`),
    title: String(raw.title ?? raw.name ?? 'Guild Contract'),
    task: String(raw.task ?? raw.description ?? raw.objective ?? 'Complete the assigned objective.'),
    xp: Number.isFinite(xpRaw) && xpRaw > 0 ? Math.round(xpRaw) : 100,
    attribute,
    difficulty,
    proofPrompt: String(
      raw.proofPrompt ?? raw.proof_prompt ?? raw.proofHint ?? 'Capture verification in the mobile app.'
    ),
    parchmentVariant: variants[idx % variants.length],
  };
}

function normalizeLootItem(raw: Record<string, unknown>, idx: number): LootItem {
  const rarity = toRarity(raw.rarity ?? raw.tier);
  const stat = toAttr(raw.stat ?? raw.attribute ?? raw.bonusStat ?? raw.bonus_stat);
  const bonusRaw = Number(raw.bonus ?? raw.statBonus ?? raw.stat_bonus ?? raw.power ?? 1);
  const colors = RARITY_COLORS[rarity];
  return {
    id: String(raw.id ?? raw.itemId ?? `loot-${idx}`),
    name: String(raw.name ?? raw.title ?? 'Enchanted Trinket'),
    rarity,
    stat,
    bonus: Number.isFinite(bonusRaw) ? Math.max(1, Math.round(bonusRaw)) : 1,
    flavor: String(
      raw.flavor ??
        raw.description ??
        raw.lore ??
        `Forged to strengthen ${ATTRIBUTE_LABELS[stat].toLowerCase()}.`
    ),
    color: colors.text,
    glowColor: colors.glow,
  };
}

export class ErrantRealmApiClient {
  private onUnauthorized: () => void;

  constructor(onUnauthorized: () => void) {
    this.onUnauthorized = onUnauthorized;
  }

  public async checkHealth(): Promise<ApiHealthResponse> {
    return apiFetch<ApiHealthResponse>('/api/health', {
      auth: false,
      timeoutMs: HEALTH_TIMEOUT_MS,
    });
  }

  public async authenticateWithGoogle(idToken: string): Promise<string> {
    const res = await apiFetch<Record<string, unknown>>('/api/auth/google', {
      method: 'POST',
      auth: false,
      body: { idToken, credential: idToken, token: idToken },
      timeoutMs: DEFAULT_TIMEOUT_MS,
    });
    const jwt =
      (typeof res.token === 'string' && res.token) ||
      (typeof res.jwt === 'string' && res.jwt) ||
      (typeof res.accessToken === 'string' && res.accessToken) ||
      '';
    if (!jwt) {
      throw new Error('Auth response missing JWT token');
    }
    setStoredJwt(jwt);
    return jwt;
  }

  public async fetchProfile(fallback: PlayerState): Promise<PlayerState> {
    const raw = await apiFetch<Record<string, unknown>>('/api/profile', {
      onUnauthorized: this.onUnauthorized,
    });
    const p = (raw.profile ?? raw.player ?? raw.user ?? raw) as Record<string, unknown>;
    const attrs = (p.attributes ?? p.stats ?? {}) as Record<string, unknown>;

    const xp = Number(p.xp ?? p.currentXp ?? p.current_xp ?? fallback.xp);
    const xpToNext = Number(p.xpToNext ?? p.xp_to_next ?? p.nextLevelXp ?? fallback.xpToNext);
    const level = Number(p.level ?? fallback.level);
    const streakDays = Number(p.streak ?? p.streakDays ?? p.streak_days ?? fallback.streakDays);

    return {
      className: String(p.className ?? p.class ?? p.heroClass ?? fallback.className),
      level: Number.isFinite(level) && level > 0 ? Math.round(level) : fallback.level,
      xp: Number.isFinite(xp) && xp >= 0 ? Math.round(xp) : fallback.xp,
      xpToNext: Number.isFinite(xpToNext) && xpToNext > 0 ? Math.round(xpToNext) : fallback.xpToNext,
      streakDays:
        Number.isFinite(streakDays) && streakDays >= 0 ? Math.round(streakDays) : fallback.streakDays,
      attributes: {
        strength: Number(attrs.strength ?? attrs.str ?? p.strength ?? fallback.attributes.strength),
        intellect: Number(attrs.intellect ?? attrs.int ?? p.intellect ?? fallback.attributes.intellect),
        charisma: Number(attrs.charisma ?? attrs.cha ?? p.charisma ?? fallback.attributes.charisma),
      },
      completedCount: Number(p.completedCount ?? p.completed_count ?? fallback.completedCount),
      lootCount: Number(p.lootCount ?? p.loot_count ?? fallback.lootCount),
    };
  }

  public async fetchQuests(): Promise<ApiQuestsResponse> {
    const raw = await apiFetch<Record<string, unknown> | Array<Record<string, unknown>>>(
      '/api/quests',
      { onUnauthorized: this.onUnauthorized }
    );
    if (Array.isArray(raw)) {
      const normalized = raw.map((q, i) => normalizeQuest(q, i));
      const active = raw
        .map((q, i) => ({ raw: q, norm: normalized[i] }))
        .filter(({ raw: q }) => {
          const s = String(q.status ?? '').toLowerCase();
          return s === 'accepted' || s === 'active' || s === 'in_progress';
        })
        .map(({ norm }) => ({ ...norm, status: 'accepted' }));
      const board = normalized.filter(
        (n) => !active.some((a) => a.id === n.id)
      );
      return { board: board.slice(0, 3), active };
    }

    const boardRaw = (raw.board ?? raw.available ?? raw.quests ?? []) as Array<Record<string, unknown>>;
    const activeRaw = (raw.active ?? raw.accepted ?? raw.activeQuests ?? []) as Array<
      Record<string, unknown>
    >;

    return {
      board: Array.isArray(boardRaw) ? boardRaw.map((q, i) => normalizeQuest(q, i)) : [],
      active: Array.isArray(activeRaw)
        ? activeRaw.map((q, i) => ({ ...normalizeQuest(q, i), status: String(q.status ?? 'accepted') }))
        : [],
    };
  }

  public async generateQuests(coords?: { lat: number; lng: number } | null): Promise<QuestDefinition[]> {
    const body = coords ? { lat: coords.lat, lng: coords.lng } : {};
    const raw = await apiFetch<Record<string, unknown> | Array<Record<string, unknown>>>(
      '/api/quests/generate',
      {
        method: 'POST',
        body,
        onUnauthorized: this.onUnauthorized,
      }
    );
    const list = Array.isArray(raw)
      ? raw
      : ((raw.quests ?? raw.board ?? raw.items ?? []) as Array<Record<string, unknown>>);
    return Array.isArray(list) ? list.map((q, i) => normalizeQuest(q, i)) : [];
  }

  public async acceptQuest(questId: string): Promise<ApiAcceptResult> {
    try {
      const res = await apiFetch<Record<string, unknown>>(
        `/api/quests/${encodeURIComponent(questId)}/accept`,
        {
          method: 'POST',
          body: { questId },
          onUnauthorized: this.onUnauthorized,
        }
      );
      return {
        ok: true,
        status: 200,
        quest: res.quest ? normalizeQuest(res.quest as Record<string, unknown>, 0) : undefined,
      };
    } catch (err) {
      if (err instanceof ApiAuthError) throw err;
      return {
        ok: false,
        status: 400,
        message: err instanceof Error ? err.message : 'Quest rejected',
      };
    }
  }

  public async fetchWorld(): Promise<ApiWorldResponse> {
    const raw = await apiFetch<Record<string, unknown>>('/api/world', {
      onUnauthorized: this.onUnauthorized,
    });
    const ev = (raw.event ?? raw.activeEvent ?? raw.worldEvent) as Record<string, unknown> | undefined;
    if (ev && (ev.title || ev.name || ev.description || ev.banner)) {
      const title = String(ev.title ?? ev.name ?? 'World Event');
      const desc = String(ev.description ?? ev.summary ?? ev.banner ?? '');
      return {
        banner: desc && !desc.includes(title) ? `WORLD EVENT: ${title} — ${desc}` : desc || `WORLD EVENT: ${title}`,
        isEvent: true,
        title,
      };
    }
    const narrative = String(
      raw.banner ?? raw.narrative ?? raw.dailyNarrative ?? raw.daily_narrative ?? raw.message ?? ''
    );
    return {
      banner: narrative || 'A quiet lantern burns over the tavern road tonight.',
      isEvent: Boolean(raw.active ?? raw.isEvent ?? false),
    };
  }

  public async fetchInventory(): Promise<LootItem[]> {
    const raw = await apiFetch<Record<string, unknown> | Array<Record<string, unknown>>>(
      '/api/inventory',
      { onUnauthorized: this.onUnauthorized }
    );
    const list = Array.isArray(raw)
      ? raw
      : ((raw.items ?? raw.inventory ?? raw.loot ?? []) as Array<Record<string, unknown>>);
    return Array.isArray(list) ? list.map((item, i) => normalizeLootItem(item, i)) : [];
  }

  public async fetchTavern(): Promise<ApiTavernResponse> {
    const raw = await apiFetch<Record<string, unknown>>('/api/tavern', {
      onUnauthorized: this.onUnauthorized,
    });
    const rumorsRaw = raw.rumors ?? raw.lines ?? raw.dialogue;
    const rumors = Array.isArray(rumorsRaw)
      ? rumorsRaw.map((l) => (typeof l === 'string' ? l : String((l as { text?: string })?.text ?? '')))
          .filter(Boolean)
      : undefined;
    return {
      greeting:
        typeof raw.greeting === 'string'
          ? raw.greeting
          : typeof raw.line === 'string'
            ? raw.line
            : undefined,
      line: typeof raw.line === 'string' ? raw.line : undefined,
      rumors,
    };
  }

  public async fetchNearbyPlaces(lat: number, lng: number): Promise<ApiNearbyPlace[]> {
    const raw = await apiFetch<Record<string, unknown> | Array<Record<string, unknown>>>(
      `/api/explore/nearby?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`,
      { onUnauthorized: this.onUnauthorized }
    );
    const list = Array.isArray(raw)
      ? raw
      : ((raw.places ?? raw.results ?? raw.locations ?? []) as Array<Record<string, unknown>>);
    if (!Array.isArray(list)) return [];
    return list.map((p) => ({
      name: String(p.name ?? 'Nearby Landmark'),
      type: typeof p.type === 'string' ? p.type : undefined,
      distanceMeters: Number.isFinite(Number(p.distanceMeters ?? p.distance))
        ? Number(p.distanceMeters ?? p.distance)
        : undefined,
      lat: Number.isFinite(Number(p.lat)) ? Number(p.lat) : undefined,
      lng: Number.isFinite(Number(p.lng)) ? Number(p.lng) : undefined,
    }));
  }
}

export function getBestEffortGeolocation(timeoutMs = 3500): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        window.clearTimeout(timer);
        resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        window.clearTimeout(timer);
        resolve(null);
      },
      { timeout: timeoutMs, maximumAge: 180000 }
    );
  });
}

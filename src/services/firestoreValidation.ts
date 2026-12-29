import type {
  AttributeKey,
  LootItem,
  ParchmentVariant,
  PlayerState,
  QuestDefinition,
  RarityTier,
} from '../game/data.ts';

export const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
export const ISO_DATE_PATTERN = /^$|^\d{4}-\d{2}-\d{2}$/;
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const VALID_ATTRIBUTES: readonly AttributeKey[] = ['strength', 'intellect', 'charisma'];
const VALID_RARITIES: readonly RarityTier[] = [
  'Common',
  'Uncommon',
  'Rare',
  'Relic',
  'Legendary',
];
const VALID_PARCHMENTS: readonly ParchmentVariant[] = [
  'aged',
  'guild',
  'royal',
  'arcane',
  'crimson',
  'charred',
];
const VALID_QUEST_STATUS = ['accepted', 'completed'] as const;
const VALID_LOOT_SOURCE = ['chest', 'boss', 'api'] as const;

export function sanitizeId(raw: string, maxLen = 80, fallbackPrefix = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}-0`;
}

export function clampInt(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function clampString(raw: string, minLen: number, maxLen: number, fallback: string): string {
  const trimmed = String(raw ?? '').trim().slice(0, maxLen);
  if (trimmed.length < minLen) return fallback.slice(0, maxLen);
  return trimmed;
}

export function sanitizeHexColor(raw: string, fallback = '#d6ccb8'): string {
  const s = String(raw ?? '').trim();
  return HEX_COLOR_PATTERN.test(s) ? s : fallback;
}

export function sanitizeIsoDate(raw: string): string {
  const s = String(raw ?? '').trim();
  return ISO_DATE_PATTERN.test(s) ? s : '';
}

export interface ProfilePayloadFields {
  ownerId: string;
  displayName: string;
  className: string;
  level: number;
  xp: number;
  xpToNext: number;
  streakDays: number;
  strength: number;
  intellect: number;
  charisma: number;
  completedCount: number;
  lootCount: number;
  bossDefeatedCount: number;
  streakClaimedDate: string;
}

export function buildSanitizedProfileFields(
  uid: string,
  displayName: string,
  player: PlayerState,
  streakClaimedDate: string,
  bossDefeatedCount: number
): ProfilePayloadFields {
  return {
    ownerId: sanitizeId(uid, 128, 'user'),
    displayName: clampString(displayName, 1, 80, 'Ranger'),
    className: clampString(player.className, 1, 40, 'Ranger'),
    level: clampInt(player.level, 1, 999, 1),
    xp: clampInt(player.xp, 0, 1000000, 0),
    xpToNext: clampInt(player.xpToNext, 100, 1000000, 500),
    streakDays: clampInt(player.streakDays, 0, 3650, 0),
    strength: clampInt(player.attributes.strength, 1, 999, 10),
    intellect: clampInt(player.attributes.intellect, 1, 999, 10),
    charisma: clampInt(player.attributes.charisma, 1, 999, 10),
    completedCount: clampInt(player.completedCount, 0, 100000, 0),
    lootCount: clampInt(player.lootCount, 0, 100000, 0),
    bossDefeatedCount: clampInt(bossDefeatedCount, 0, 100000, 0),
    streakClaimedDate: sanitizeIsoDate(streakClaimedDate),
  };
}

export function buildSanitizedQuestFields(
  uid: string,
  quest: QuestDefinition,
  status: 'accepted' | 'completed'
) {
  const attribute = VALID_ATTRIBUTES.includes(quest.attribute) ? quest.attribute : 'strength';
  const parchmentVariant =
    quest.parchmentVariant && VALID_PARCHMENTS.includes(quest.parchmentVariant)
      ? quest.parchmentVariant
      : 'aged';
  return {
    ownerId: sanitizeId(uid, 128, 'user'),
    questId: sanitizeId(quest.id, 80, 'quest'),
    title: clampString(quest.title, 1, 120, 'Guild Contract'),
    task: clampString(quest.task, 1, 280, 'Complete the quest objective.'),
    xp: clampInt(quest.xp, 1, 5000, 100),
    attribute,
    difficulty: clampInt(quest.difficulty, 1, 5, 2) as 1 | 2 | 3 | 4 | 5,
    proofPrompt: clampString(quest.proofPrompt, 1, 280, 'Capture proof in the mobile app.'),
    parchmentVariant,
    status: VALID_QUEST_STATUS.includes(status) ? status : 'accepted',
  };
}

export function buildSanitizedInventoryFields(
  uid: string,
  item: LootItem,
  source: 'chest' | 'boss' | 'api'
) {
  const rarity = VALID_RARITIES.includes(item.rarity) ? item.rarity : 'Common';
  const stat = VALID_ATTRIBUTES.includes(item.stat) ? item.stat : 'strength';
  return {
    ownerId: sanitizeId(uid, 128, 'user'),
    itemId: sanitizeId(item.id, 80, 'loot'),
    name: clampString(item.name, 1, 100, 'Enchanted Trinket'),
    rarity,
    stat,
    bonus: clampInt(item.bonus, 0, 100, 1),
    flavor: clampString(item.flavor, 1, 280, 'A relic of the realm.'),
    color: sanitizeHexColor(item.color, '#d6ccb8'),
    glowColor: sanitizeHexColor(item.glowColor, '#b8aa90'),
    source: VALID_LOOT_SOURCE.includes(source) ? source : 'chest',
  };
}

/**
 * Pure mirror of the Firestore security rules contract for fast unit verification.
 */
export function evaluateDirtyDozenRuleCheck(
  scenario: {
    authUid: string | null;
    emailVerified: boolean;
    pathUserId: string;
    docId?: string;
    operation: 'get' | 'list' | 'create' | 'update';
    collection: 'users' | 'private' | 'quests' | 'inventory';
    parentExists?: boolean;
    existing?: Record<string, unknown>;
    incoming?: Record<string, unknown>;
  }
): 'ALLOW' | 'PERMISSION_DENIED' {
  const { authUid, emailVerified, pathUserId, docId, operation, collection, parentExists, existing, incoming } =
    scenario;

  if (!authUid) return 'PERMISSION_DENIED';
  if (authUid !== pathUserId) return 'PERMISSION_DENIED';
  if (!ID_PATTERN.test(pathUserId) || pathUserId.length > 128) return 'PERMISSION_DENIED';
  if (operation === 'list') {
    if (collection === 'users' || collection === 'private') return 'PERMISSION_DENIED';
    return existing?.ownerId === authUid ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  if (operation === 'get') {
    if (collection === 'private' && docId !== 'contact') return 'PERMISSION_DENIED';
    if (docId && (!ID_PATTERN.test(docId) || docId.length > 80)) return 'PERMISSION_DENIED';
    return 'ALLOW';
  }
  // Write checks
  if (!emailVerified || !incoming) return 'PERMISSION_DENIED';
  if (incoming.ownerId !== authUid || incoming.ownerId !== pathUserId) return 'PERMISSION_DENIED';
  if (collection !== 'users' && !parentExists) return 'PERMISSION_DENIED';
  if (docId && (!ID_PATTERN.test(docId) || docId.length > 80)) return 'PERMISSION_DENIED';

  if (collection === 'users') {
    const allowed = new Set([
      'ownerId', 'displayName', 'className', 'level', 'xp', 'xpToNext',
      'streakDays', 'strength', 'intellect', 'charisma',
      'completedCount', 'lootCount', 'bossDefeatedCount',
      'streakClaimedDate', 'createdAt', 'updatedAt',
    ]);
    for (const k of Object.keys(incoming)) if (!allowed.has(k)) return 'PERMISSION_DENIED';
    if (incoming.createdAt !== 'SERVER_TIME' && operation === 'create') return 'PERMISSION_DENIED';
    if (typeof incoming.level !== 'number' || incoming.level < 1 || incoming.level > 999) {
      return 'PERMISSION_DENIED';
    }
    if (typeof incoming.xp !== 'number' || incoming.xp < 0 || incoming.xp > 1000000) {
      return 'PERMISSION_DENIED';
    }
    if (operation === 'update' && existing && incoming.ownerId !== existing.ownerId) {
      return 'PERMISSION_DENIED';
    }
    return 'ALLOW';
  }
  if (collection === 'quests') {
    if (operation === 'update' && existing?.status === 'completed') return 'PERMISSION_DENIED';
    return 'ALLOW';
  }
  if (collection === 'inventory') {
    if (operation === 'update') return 'PERMISSION_DENIED';
    if (!VALID_RARITIES.includes(incoming.rarity as RarityTier)) return 'PERMISSION_DENIED';
    if (!HEX_COLOR_PATTERN.test(String(incoming.color ?? ''))) return 'PERMISSION_DENIED';
    return 'ALLOW';
  }
  if (collection === 'private') {
    if (docId !== 'contact') return 'PERMISSION_DENIED';
    if (!EMAIL_PATTERN.test(String(incoming.email ?? ''))) return 'PERMISSION_DENIED';
    return 'ALLOW';
  }
  return 'PERMISSION_DENIED';
}

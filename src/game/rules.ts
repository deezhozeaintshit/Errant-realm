import {
  type AttributeKey,
  INITIAL_PLAYER_STATE,
  LEGENDARY_BOSS_LOOT,
  LOOT_TABLE,
  type LootItem,
  type PlayerState,
  QUEST_POOL,
  type QuestDefinition,
  WORLD_EVENT,
} from './data.ts';

export type QuestStatus = 'board' | 'accepted' | 'judging' | 'completed';

export interface ActiveQuest extends QuestDefinition {
  status: QuestStatus;
  acceptedAt: number;
}

export interface ProofVerdict {
  questId: string;
  confidence: number; // 0-100 integer
  passed: boolean;
  summary: string;
  bonusLoot: boolean;
}

export interface XpGainResult {
  nextPlayer: PlayerState;
  leveledUp: boolean;
  levelsGained: number;
  baseXp: number;
  streakBonusXp: number;
  totalXp: number;
  streakMultiplier: number;
}

export interface StreakBonusStatus {
  eligible: boolean;
  multiplier: number;
  days: number;
  label: string;
}

export interface BossUnitState {
  id: 'prime' | 'split-left' | 'split-right';
  hp: number;
  maxHp: number;
  alive: boolean;
  scale: number;
}

export interface WeeklyBossState {
  phase: 'active' | 'split' | 'defeated';
  units: BossUnitState[];
  dropLoot: LootItem | null;
}

export function cloneInitialPlayer(): PlayerState {
  return {
    ...INITIAL_PLAYER_STATE,
    attributes: { ...INITIAL_PLAYER_STATE.attributes },
  };
}

export function getStarterBoardQuests(): QuestDefinition[] {
  return QUEST_POOL.slice(0, 3);
}

/**
 * Computes daily streak ember-glow bonus eligibility for the day's first completed quest.
 */
export function evaluateDailyStreakBonus(
  streakDays: number,
  alreadyClaimedToday: boolean
): StreakBonusStatus {
  if (alreadyClaimedToday || streakDays < 1) {
    return {
      eligible: false,
      multiplier: 1,
      days: streakDays,
      label: alreadyClaimedToday ? 'Ember bonus claimed today' : 'Build a streak for ember XP',
    };
  }
  const multiplier = streakDays >= 6 ? 1.5 : streakDays >= 3 ? 1.25 : 1.1;
  return {
    eligible: true,
    multiplier,
    days: streakDays,
    label: `${multiplier}x Ember Streak Bonus ready`,
  };
}

/**
 * Deterministic-friendly PRNG when seed is provided, falling back to Math.random.
 */
export function dealFreshQuests(
  pool: QuestDefinition[],
  excludeIds: ReadonlySet<string>,
  count = 3,
  rng: () => number = Math.random
): QuestDefinition[] {
  const candidates = pool.filter((q) => !excludeIds.has(q.id));
  const source = candidates.length >= count ? [...candidates] : [...pool];

  for (let i = source.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [source[i], source[j]] = [source[j], source[i]];
  }

  const picked: QuestDefinition[] = [];
  const usedAttrs = new Set<AttributeKey>();

  for (const q of source) {
    if (picked.length >= count) break;
    if (!usedAttrs.has(q.attribute)) {
      picked.push(q);
      usedAttrs.add(q.attribute);
    }
  }
  for (const q of source) {
    if (picked.length >= count) break;
    if (!picked.some((item) => item.id === q.id)) {
      picked.push(q);
    }
  }
  return picked.slice(0, count);
}

export function canAcceptQuest(
  questId: string,
  log: ReadonlyArray<ActiveQuest>,
  maxActive = 4
): boolean {
  if (log.length >= maxActive) return false;
  return !log.some((q) => q.id === questId && q.status !== 'completed');
}

export function createAcceptedQuest(quest: QuestDefinition, now = Date.now()): ActiveQuest {
  return {
    ...quest,
    status: 'accepted',
    acceptedAt: now,
  };
}

export function simulateProofVerdict(
  quest: QuestDefinition,
  rng: () => number = Math.random
): ProofVerdict {
  const confidence = Math.min(99, Math.max(84, Math.floor(86 + rng() * 14)));
  const summaries: Record<AttributeKey, string> = {
    strength: 'Stride cadence and exertion signature verified.',
    intellect: 'Craft markers and lighting geometry verified.',
    charisma: 'Social timing and goodwill resonance verified.',
  };
  return {
    questId: quest.id,
    confidence,
    passed: true,
    summary: summaries[quest.attribute],
    bonusLoot: WORLD_EVENT.lootMultiplier > 1,
  };
}

export function rollLootItem(
  preferredStat?: AttributeKey,
  rollCount = 0,
  rng: () => number = Math.random
): LootItem {
  if (rollCount === 0) {
    return LOOT_TABLE[0];
  }
  const matching = preferredStat
    ? LOOT_TABLE.filter((item) => item.stat === preferredStat)
    : LOOT_TABLE;
  const bucket = matching.length > 0 && rng() < 0.65 ? matching : LOOT_TABLE;
  const index = Math.floor(rng() * bucket.length) % bucket.length;
  return bucket[index];
}

export function applyQuestCompletion(
  player: PlayerState,
  baseXp: number,
  loot: LootItem,
  streakMultiplier = 1
): XpGainResult {
  const cleanBase = Math.max(0, Math.round(baseXp));
  const totalXp = Math.round(cleanBase * Math.max(1, streakMultiplier));
  const streakBonusXp = Math.max(0, totalXp - cleanBase);

  let xp = player.xp + totalXp;
  let level = player.level;
  let levelsGained = 0;
  const xpToNext = player.xpToNext;

  while (xp >= xpToNext) {
    xp -= xpToNext;
    level += 1;
    levelsGained += 1;
  }

  const nextAttributes: Record<AttributeKey, number> = {
    ...player.attributes,
  };
  nextAttributes[loot.stat] += loot.bonus;
  if (levelsGained > 0) {
    nextAttributes.strength += levelsGained;
    nextAttributes.intellect += levelsGained;
    nextAttributes.charisma += levelsGained;
  }

  return {
    nextPlayer: {
      ...player,
      level,
      xp,
      xpToNext,
      attributes: nextAttributes,
      completedCount: player.completedCount + 1,
      lootCount: player.lootCount + WORLD_EVENT.lootMultiplier,
    },
    leveledUp: levelsGained > 0,
    levelsGained,
    baseXp: cleanBase,
    streakBonusXp,
    totalXp,
    streakMultiplier: Math.max(1, streakMultiplier),
  };
}

export function nextRumorIndex(currentIndex: number, total: number): number {
  if (total <= 0) return 0;
  return (currentIndex + 1) % total;
}

/**
 * Attribute-themed customized difficulty pips (zero emojis — pure geometric Unicode symbols).
 */
export function formatDifficultyPips(
  difficulty: number,
  attribute: AttributeKey = 'strength',
  max = 5
): string {
  const clamped = Math.max(1, Math.min(max, Math.round(difficulty)));
  const glyphs: Record<AttributeKey, [string, string]> = {
    strength: ['▲', '△'],
    intellect: ['✦', '✧'],
    charisma: ['◆', '◇'],
  };
  const [filled, empty] = glyphs[attribute];
  return `${filled.repeat(clamped)}${empty.repeat(max - clamped)}`;
}

// --- Weekly Boss: Golden Slime State Machine ---

export function createInitialBossState(): WeeklyBossState {
  return {
    phase: 'active',
    units: [{ id: 'prime', hp: 100, maxHp: 100, alive: true, scale: 1.0 }],
    dropLoot: null,
  };
}

export function applyBossHit(
  state: WeeklyBossState,
  targetId: BossUnitState['id'],
  damage = 25
): { nextState: WeeklyBossState; didSplit: boolean; didDefeat: boolean; dmg: number } {
  if (state.phase === 'defeated') {
    return { nextState: state, didSplit: false, didDefeat: false, dmg: 0 };
  }

  const units = state.units.map((u) => ({ ...u }));
  const target = units.find((u) => u.id === targetId && u.alive);
  if (!target) {
    return { nextState: state, didSplit: false, didDefeat: false, dmg: 0 };
  }

  target.hp = Math.max(0, target.hp - damage);
  let didSplit = false;

  // Prime Golden Slime splits into two smaller slimes at half health!
  if (state.phase === 'active' && target.id === 'prime' && target.hp <= target.maxHp / 2) {
    didSplit = true;
    return {
      nextState: {
        phase: 'split',
        units: [
          { id: 'split-left', hp: 40, maxHp: 40, alive: true, scale: 0.62 },
          { id: 'split-right', hp: 40, maxHp: 40, alive: true, scale: 0.62 },
        ],
        dropLoot: null,
      },
      didSplit: true,
      didDefeat: false,
      dmg: damage,
    };
  }

  if (target.hp === 0) {
    target.alive = false;
  }

  const anyAlive = units.some((u) => u.alive);
  if (!anyAlive) {
    return {
      nextState: {
        phase: 'defeated',
        units,
        dropLoot: LEGENDARY_BOSS_LOOT,
      },
      didSplit,
      didDefeat: true,
      dmg: damage,
    };
  }

  return {
    nextState: {
      ...state,
      units,
    },
    didSplit,
    didDefeat: false,
    dmg: damage,
  };
}

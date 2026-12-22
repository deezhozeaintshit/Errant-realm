import test from 'node:test';
import assert from 'node:assert/strict';
import { GARRICK_LINES, LEGENDARY_BOSS_LOOT, LOOT_TABLE, QUEST_POOL } from './data.ts';
import {
  applyBossHit,
  applyQuestCompletion,
  canAcceptQuest,
  cloneInitialPlayer,
  createAcceptedQuest,
  createInitialBossState,
  dealFreshQuests,
  evaluateDailyStreakBonus,
  formatDifficultyPips,
  getStarterBoardQuests,
  nextRumorIndex,
  rollLootItem,
  simulateProofVerdict,
} from './rules.ts';

test('starter board contains the three signature quests verbatim', () => {
  const starters = getStarterBoardQuests();
  assert.equal(starters.length, 3);
  assert.equal(starters[0].title, 'The Morning Patrol');
  assert.equal(starters[0].xp, 120);
  assert.equal(starters[0].attribute, 'strength');
  assert.equal(starters[1].title, 'Proof of the Hearth');
  assert.equal(starters[1].xp, 90);
  assert.equal(starters[1].attribute, 'intellect');
  assert.equal(starters[2].title, 'A Kind Word');
  assert.equal(starters[2].xp, 150);
  assert.equal(starters[2].attribute, 'charisma');
});

test('quest pool contains at least twelve distinct real-life quests with parchment variants', () => {
  assert.ok(QUEST_POOL.length >= 12);
  const ids = new Set(QUEST_POOL.map((q) => q.id));
  assert.equal(ids.size, QUEST_POOL.length);
  const attrs = new Set(QUEST_POOL.map((q) => q.attribute));
  assert.deepEqual([...attrs].sort(), ['charisma', 'intellect', 'strength']);
  const variants = new Set(QUEST_POOL.map((q) => q.parchmentVariant));
  assert.ok(variants.size >= 4);
});

test('dealing fresh quests avoids previous IDs and balances attributes', () => {
  const starters = getStarterBoardQuests();
  const exclude = new Set(starters.map((q) => q.id));
  let seed = 0.25;
  const rng = () => {
    seed = (seed * 1.618 + 0.37) % 1;
    return seed;
  };
  const dealt = dealFreshQuests(QUEST_POOL, exclude, 3, rng);
  assert.equal(dealt.length, 3);
  for (const q of dealt) {
    assert.equal(exclude.has(q.id), false);
  }
  const attrs = new Set(dealt.map((q) => q.attribute));
  assert.equal(attrs.size, 3);
});

test('daily streak bonus awards 1.5x ember multiplier for 6-day streak once per day', () => {
  const eligible = evaluateDailyStreakBonus(6, false);
  assert.equal(eligible.eligible, true);
  assert.equal(eligible.multiplier, 1.5);

  const claimed = evaluateDailyStreakBonus(6, true);
  assert.equal(claimed.eligible, false);
  assert.equal(claimed.multiplier, 1);

  const player = cloneInitialPlayer();
  const boosted = applyQuestCompletion(player, 120, rollLootItem('strength', 0), eligible.multiplier);
  assert.equal(boosted.baseXp, 120);
  assert.equal(boosted.streakBonusXp, 60);
  assert.equal(boosted.totalXp, 180);
  assert.equal(boosted.leveledUp, true); // 340 + 180 = 520 -> Lv 8, 20 XP
  assert.equal(boosted.nextPlayer.level, 8);
  assert.equal(boosted.nextPlayer.xp, 20);
});

test('XP completion updates stats cleanly and rolls over level at 500 XP without streak multiplier', () => {
  const player = cloneInitialPlayer();
  const firstLoot = rollLootItem('strength', 0);
  assert.equal(firstLoot.name, 'Emberstep Boots');

  const step1 = applyQuestCompletion(player, 120, firstLoot, 1);
  assert.equal(step1.leveledUp, false);
  assert.equal(step1.nextPlayer.xp, 460);
  assert.equal(step1.nextPlayer.attributes.strength, 16);

  const step2 = applyQuestCompletion(step1.nextPlayer, 90, LOOT_TABLE[1], 1);
  assert.equal(step2.leveledUp, true);
  assert.equal(step2.nextPlayer.level, 8);
  assert.equal(step2.nextPlayer.xp, 50);
});

test('weekly boss Golden Slime splits at half HP and drops legendary loot on defeat', () => {
  let state = createInitialBossState();
  assert.equal(state.phase, 'active');

  const hit1 = applyBossHit(state, 'prime', 25);
  assert.equal(hit1.didSplit, false);
  assert.equal(hit1.nextState.units[0].hp, 75);

  const hit2 = applyBossHit(hit1.nextState, 'prime', 25);
  assert.equal(hit2.didSplit, true);
  assert.equal(hit2.nextState.phase, 'split');
  assert.equal(hit2.nextState.units.length, 2);

  // Defeat left mini-slime
  let s = applyBossHit(hit2.nextState, 'split-left', 40).nextState;
  assert.equal(s.phase, 'split');
  assert.equal(s.units[0].alive, false);

  // Defeat right mini-slime -> legendary loot drop
  const finalHit = applyBossHit(s, 'split-right', 40);
  assert.equal(finalHit.didDefeat, true);
  assert.equal(finalHit.nextState.phase, 'defeated');
  assert.equal(finalHit.nextState.dropLoot?.rarity, 'Legendary');
  assert.equal(finalHit.nextState.dropLoot?.name, LEGENDARY_BOSS_LOOT.name);
});

test('canAcceptQuest, verdict, rumor wrap, and custom difficulty pips work correctly', () => {
  const [q1, q2] = QUEST_POOL;
  const log = [createAcceptedQuest(q1)];
  assert.equal(canAcceptQuest(q1.id, log), false);
  assert.equal(canAcceptQuest(q2.id, log), true);

  const verdict = simulateProofVerdict(q1, () => 0.7);
  assert.equal(verdict.passed, true);
  assert.ok(verdict.confidence >= 84 && verdict.confidence <= 99);

  assert.equal(nextRumorIndex(GARRICK_LINES.rumors.length - 1, GARRICK_LINES.rumors.length), 0);
  assert.equal(formatDifficultyPips(3, 'strength'), '▲▲▲△△');
  assert.equal(formatDifficultyPips(2, 'intellect'), '✦✦✧✧✧');
  assert.equal(formatDifficultyPips(4, 'charisma'), '◆◆◆◆◇');
});

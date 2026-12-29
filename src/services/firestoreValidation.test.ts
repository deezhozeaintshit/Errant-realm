import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_PLAYER_STATE, LEGENDARY_BOSS_LOOT, QUEST_POOL } from '../game/data.ts';
import {
  buildSanitizedInventoryFields,
  buildSanitizedProfileFields,
  buildSanitizedQuestFields,
  evaluateDirtyDozenRuleCheck,
} from './firestoreValidation.ts';

test('sanitized payload builders strictly satisfy blueprint constraints', () => {
  const profile = buildSanitizedProfileFields(
    'user/123 bad!',
    '   ' + 'A'.repeat(120),
    { ...INITIAL_PLAYER_STATE, level: 9999, xp: -5 },
    'invalid-date',
    -2
  );
  assert.equal(profile.ownerId, 'user-123-bad-');
  assert.equal(profile.displayName.length, 80);
  assert.equal(profile.level, 999);
  assert.equal(profile.xp, 0);
  assert.equal(profile.streakClaimedDate, '');
  assert.equal(profile.bossDefeatedCount, 0);

  const quest = buildSanitizedQuestFields('alice', QUEST_POOL[0], 'accepted');
  assert.equal(quest.questId, 'morning-patrol');
  assert.equal(quest.status, 'accepted');

  const loot = buildSanitizedInventoryFields('alice', LEGENDARY_BOSS_LOOT, 'boss');
  assert.equal(loot.rarity, 'Legendary');
  assert.match(loot.color, /^#[0-9a-fA-F]{6}$/);
});

test('all Dirty Dozen adversarial scenarios return PERMISSION_DENIED', () => {
  const baseProfile = {
    ownerId: 'alice',
    level: 7,
    xp: 340,
    createdAt: 'SERVER_TIME',
    updatedAt: 'SERVER_TIME',
  };

  // 1. Identity spoofing
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'bob',
      emailVerified: true,
      pathUserId: 'alice',
      operation: 'create',
      collection: 'users',
      incoming: baseProfile,
    }),
    'PERMISSION_DENIED'
  );
  // 2. Owner field tamper
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'alice',
      emailVerified: true,
      pathUserId: 'alice',
      operation: 'update',
      collection: 'users',
      existing: baseProfile,
      incoming: { ...baseProfile, ownerId: 'bob' },
    }),
    'PERMISSION_DENIED'
  );
  // 3. Shadow field injection
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'alice',
      emailVerified: true,
      pathUserId: 'alice',
      operation: 'create',
      collection: 'users',
      incoming: { ...baseProfile, isAdmin: true },
    }),
    'PERMISSION_DENIED'
  );
  // 4. Timestamp forgery
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'alice',
      emailVerified: true,
      pathUserId: 'alice',
      operation: 'create',
      collection: 'users',
      incoming: { ...baseProfile, createdAt: '2020-01-01T00:00:00Z' },
    }),
    'PERMISSION_DENIED'
  );
  // 5. Value poisoning (string XP / out-of-range level)
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'alice',
      emailVerified: true,
      pathUserId: 'alice',
      operation: 'update',
      collection: 'users',
      existing: baseProfile,
      incoming: { ...baseProfile, xp: '999999', level: 50000 },
    }),
    'PERMISSION_DENIED'
  );
  // 6. Unverified email write
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'alice',
      emailVerified: false,
      pathUserId: 'alice',
      operation: 'create',
      collection: 'users',
      incoming: baseProfile,
    }),
    'PERMISSION_DENIED'
  );
  // 7. Cross-user PII read
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'bob',
      emailVerified: true,
      pathUserId: 'alice',
      docId: 'contact',
      operation: 'get',
      collection: 'private',
    }),
    'PERMISSION_DENIED'
  );
  // 8. Invalid doc ID poisoning
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'alice',
      emailVerified: true,
      pathUserId: 'alice',
      docId: 'bad$id',
      operation: 'create',
      collection: 'private',
      parentExists: true,
      incoming: { ownerId: 'alice', email: 'alice@example.com' },
    }),
    'PERMISSION_DENIED'
  );
  // 9. Orphaned subcollection write without parent profile
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'alice',
      emailVerified: true,
      pathUserId: 'alice',
      docId: 'q1',
      operation: 'create',
      collection: 'quests',
      parentExists: false,
      incoming: { ownerId: 'alice', status: 'accepted' },
    }),
    'PERMISSION_DENIED'
  );
  // 10. Terminal state revert
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'alice',
      emailVerified: true,
      pathUserId: 'alice',
      docId: 'q1',
      operation: 'update',
      collection: 'quests',
      parentExists: true,
      existing: { ownerId: 'alice', status: 'completed' },
      incoming: { ownerId: 'alice', status: 'accepted' },
    }),
    'PERMISSION_DENIED'
  );
  // 11. Unscoped cross-user list scrape
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'bob',
      emailVerified: true,
      pathUserId: 'alice',
      operation: 'list',
      collection: 'quests',
      existing: { ownerId: 'alice' },
    }),
    'PERMISSION_DENIED'
  );
  // 12. Invalid rarity / color injection
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'alice',
      emailVerified: true,
      pathUserId: 'alice',
      docId: 'item1',
      operation: 'create',
      collection: 'inventory',
      parentExists: true,
      incoming: { ownerId: 'alice', rarity: 'MythicGod', color: 'javascript:alert(1)' },
    }),
    'PERMISSION_DENIED'
  );

  // Legitimate owner write allowed
  assert.equal(
    evaluateDirtyDozenRuleCheck({
      authUid: 'alice',
      emailVerified: true,
      pathUserId: 'alice',
      operation: 'create',
      collection: 'users',
      incoming: baseProfile,
    }),
    'ALLOW'
  );
});

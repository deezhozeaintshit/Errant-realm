import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase.ts';
import type { LootItem, PlayerState, QuestDefinition } from '../game/data.ts';
import type { ActiveQuest } from '../game/rules.ts';
import { OperationType, handleFirestoreError } from './firestoreErrors.ts';
import {
  EMAIL_PATTERN,
  buildSanitizedInventoryFields,
  buildSanitizedProfileFields,
  buildSanitizedQuestFields,
  sanitizeId,
  sanitizeIsoDate,
} from './firestoreValidation.ts';

export interface HydratedCloudState {
  player: PlayerState;
  displayName: string;
  streakClaimedDate: string;
  bossDefeatedCount: number;
  quests: ActiveQuest[];
  inventory: LootItem[];
}

export async function ensureUserProfileAndContact(
  user: User,
  fallbackPlayer: PlayerState,
  initialStreakClaimedDate: string
): Promise<{
  player: PlayerState;
  displayName: string;
  streakClaimedDate: string;
  bossDefeatedCount: number;
}> {
  const uid = sanitizeId(user.uid, 128, 'user');
  const profilePath = `users/${uid}`;
  const profileRef = doc(db, 'users', uid);

  let player: PlayerState = fallbackPlayer;
  let displayName = user.displayName || 'Ranger';
  let streakClaimedDate = sanitizeIsoDate(initialStreakClaimedDate);
  let bossDefeatedCount = 0;

  try {
    const snap = await getDoc(profileRef);
    if (snap.exists()) {
      const data = snap.data();
      player = {
        className: typeof data.className === 'string' ? data.className : fallbackPlayer.className,
        level: typeof data.level === 'number' ? data.level : fallbackPlayer.level,
        xp: typeof data.xp === 'number' ? data.xp : fallbackPlayer.xp,
        xpToNext: typeof data.xpToNext === 'number' ? data.xpToNext : fallbackPlayer.xpToNext,
        streakDays:
          typeof data.streakDays === 'number' ? data.streakDays : fallbackPlayer.streakDays,
        attributes: {
          strength:
            typeof data.strength === 'number' ? data.strength : fallbackPlayer.attributes.strength,
          intellect:
            typeof data.intellect === 'number'
              ? data.intellect
              : fallbackPlayer.attributes.intellect,
          charisma:
            typeof data.charisma === 'number' ? data.charisma : fallbackPlayer.attributes.charisma,
        },
        completedCount:
          typeof data.completedCount === 'number'
            ? data.completedCount
            : fallbackPlayer.completedCount,
        lootCount: typeof data.lootCount === 'number' ? data.lootCount : fallbackPlayer.lootCount,
      };
      if (typeof data.displayName === 'string' && data.displayName.length > 0) {
        displayName = data.displayName;
      }
      if (typeof data.streakClaimedDate === 'string') {
        streakClaimedDate = sanitizeIsoDate(data.streakClaimedDate);
      }
      if (typeof data.bossDefeatedCount === 'number') {
        bossDefeatedCount = data.bossDefeatedCount;
      }
    } else {
      const fields = buildSanitizedProfileFields(
        uid,
        displayName,
        fallbackPlayer,
        streakClaimedDate,
        0
      );
      await setDoc(profileRef, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }

  // Strictly isolated PII document in split subcollection (/users/{uid}/private/contact)
  if (user.email && EMAIL_PATTERN.test(user.email)) {
    const contactPath = `users/${uid}/private/contact`;
    const contactRef = doc(db, 'users', uid, 'private', 'contact');
    try {
      const contactSnap = await getDoc(contactRef);
      const emailTrimmed = user.email.trim().slice(0, 254);
      if (!contactSnap.exists()) {
        await setDoc(contactRef, {
          ownerId: uid,
          email: emailTrimmed,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (contactSnap.data().email !== emailTrimmed) {
        await updateDoc(contactRef, {
          email: emailTrimmed,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, contactPath);
    }
  }

  return { player, displayName, streakClaimedDate, bossDefeatedCount };
}

export async function saveUserProgress(
  uid: string,
  displayName: string,
  player: PlayerState,
  streakClaimedDate: string,
  bossDefeatedCount: number
): Promise<void> {
  const safeUid = sanitizeId(uid, 128, 'user');
  const path = `users/${safeUid}`;
  const fields = buildSanitizedProfileFields(
    safeUid,
    displayName,
    player,
    streakClaimedDate,
    bossDefeatedCount
  );
  // Exclude immutable fields (ownerId, createdAt) from targeted updateDoc
  const { ownerId: _ownerId, ...updatable } = fields;
  void _ownerId;
  try {
    await updateDoc(doc(db, 'users', safeUid), {
      ...updatable,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadUserQuests(uid: string): Promise<ActiveQuest[]> {
  const safeUid = sanitizeId(uid, 128, 'user');
  const path = `users/${safeUid}/quests`;
  try {
    const q = query(
      collection(db, 'users', safeUid, 'quests'),
      where('ownerId', '==', safeUid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.questId ?? d.id),
        title: String(data.title ?? 'Guild Contract'),
        task: String(data.task ?? ''),
        xp: Number(data.xp ?? 100),
        attribute: data.attribute,
        difficulty: Number(data.difficulty ?? 2) as 1 | 2 | 3 | 4 | 5,
        proofPrompt: String(data.proofPrompt ?? ''),
        parchmentVariant: data.parchmentVariant,
        status: data.status === 'completed' ? 'completed' : 'accepted',
        acceptedAt: Date.now(),
      } satisfies ActiveQuest;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAcceptedQuest(uid: string, quest: QuestDefinition): Promise<void> {
  const safeUid = sanitizeId(uid, 128, 'user');
  const safeQuestId = sanitizeId(quest.id, 80, 'quest');
  const path = `users/${safeUid}/quests/${safeQuestId}`;
  const ref = doc(db, 'users', safeUid, 'quests', safeQuestId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) return; // Do not overwrite accepted or terminal completed quest
    const fields = buildSanitizedQuestFields(safeUid, quest, 'accepted');
    await setDoc(ref, {
      ...fields,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markQuestCompletedInCloud(uid: string, questId: string): Promise<void> {
  const safeUid = sanitizeId(uid, 128, 'user');
  const safeQuestId = sanitizeId(questId, 80, 'quest');
  const path = `users/${safeUid}/quests/${safeQuestId}`;
  const ref = doc(db, 'users', safeUid, 'quests', safeQuestId);
  try {
    const existing = await getDoc(ref);
    if (!existing.exists() || existing.data().status === 'completed') return;
    await updateDoc(ref, {
      status: 'completed',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadUserInventory(uid: string): Promise<LootItem[]> {
  const safeUid = sanitizeId(uid, 128, 'user');
  const path = `users/${safeUid}/inventory`;
  try {
    const q = query(
      collection(db, 'users', safeUid, 'inventory'),
      where('ownerId', '==', safeUid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.itemId ?? d.id),
        name: String(data.name ?? 'Enchanted Trinket'),
        rarity: data.rarity,
        stat: data.stat,
        bonus: Number(data.bonus ?? 1),
        flavor: String(data.flavor ?? ''),
        color: String(data.color ?? '#d6ccb8'),
        glowColor: String(data.glowColor ?? '#b8aa90'),
      } satisfies LootItem;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveLootItemInCloud(
  uid: string,
  item: LootItem,
  source: 'chest' | 'boss' | 'api'
): Promise<void> {
  const safeUid = sanitizeId(uid, 128, 'user');
  const safeItemId = sanitizeId(item.id, 80, 'loot');
  const path = `users/${safeUid}/inventory/${safeItemId}`;
  const ref = doc(db, 'users', safeUid, 'inventory', safeItemId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) return; // Inventory docs are immutable once granted
    const fields = buildSanitizedInventoryFields(safeUid, item, source);
    await setDoc(ref, {
      ...fields,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function hydrateCloudStateForUser(
  user: User,
  fallbackPlayer: PlayerState,
  initialStreakClaimedDate: string
): Promise<HydratedCloudState> {
  const profile = await ensureUserProfileAndContact(
    user,
    fallbackPlayer,
    initialStreakClaimedDate
  );
  const [quests, inventory] = await Promise.all([
    loadUserQuests(user.uid),
    loadUserInventory(user.uid),
  ]);
  return {
    ...profile,
    quests,
    inventory,
  };
}

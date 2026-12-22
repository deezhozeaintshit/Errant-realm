export type AttributeKey = 'strength' | 'intellect' | 'charisma';

export type RarityTier = 'Common' | 'Uncommon' | 'Rare' | 'Relic' | 'Legendary';

export type ParchmentVariant = 'aged' | 'guild' | 'royal' | 'arcane' | 'crimson' | 'charred';

export interface QuestDefinition {
  id: string;
  title: string;
  task: string;
  xp: number;
  attribute: AttributeKey;
  difficulty: 1 | 2 | 3 | 4 | 5;
  proofPrompt: string;
  parchmentVariant?: ParchmentVariant;
}

export interface LootItem {
  id: string;
  name: string;
  rarity: RarityTier;
  stat: AttributeKey;
  bonus: number;
  flavor: string;
  color: string;
  glowColor: string;
}

export interface PlayerState {
  className: string;
  level: number;
  xp: number;
  xpToNext: number;
  streakDays: number;
  attributes: Record<AttributeKey, number>;
  completedCount: number;
  lootCount: number;
}

export const WORLD_EVENT = {
  banner: 'WORLD EVENT: Golden Slime Invasion, double loot until midnight.',
  shortTitle: 'Golden Slime Invasion',
  lootMultiplier: 2,
  xpBonusMultiplier: 1,
} as const;

export const INITIAL_PLAYER_STATE: PlayerState = {
  className: 'Ranger',
  level: 7,
  xp: 340,
  xpToNext: 500,
  streakDays: 6,
  attributes: {
    strength: 14,
    intellect: 11,
    charisma: 12,
  },
  completedCount: 0,
  lootCount: 0,
};

export const ATTRIBUTE_LABELS: Record<AttributeKey, string> = {
  strength: 'Strength',
  intellect: 'Intellect',
  charisma: 'Charisma',
};

export const ATTRIBUTE_COLORS: Record<AttributeKey, string> = {
  strength: '#d45424', // warm ember
  intellect: '#8c4cf0', // single purple plasma accent for magic
  charisma: '#c48f2e', // burnished gold
};

export const RARITY_COLORS: Record<RarityTier, { text: string; border: string; glow: string }> = {
  Common: { text: '#d6ccb8', border: '#8c806d', glow: '#b8aa90' },
  Uncommon: { text: '#7ec88a', border: '#4e8a59', glow: '#76d186' },
  Rare: { text: '#f2c96b', border: '#c9973b', glow: '#f2c96b' },
  Relic: { text: '#c299ff', border: '#9b5cff', glow: '#9b5cff' },
  Legendary: { text: '#ffda78', border: '#ffae2b', glow: '#ffc23d' },
};

// First three are the exact opening board quests requested by the player.
export const QUEST_POOL: QuestDefinition[] = [
  {
    id: 'morning-patrol',
    title: 'The Morning Patrol',
    task: 'Walk 2,000 steps before noon.',
    xp: 120,
    attribute: 'strength',
    difficulty: 2,
    proofPrompt: 'Step counter or trail landmark snapshot.',
    parchmentVariant: 'aged',
  },
  {
    id: 'proof-of-hearth',
    title: 'Proof of the Hearth',
    task: 'Photograph a meal you cooked yourself.',
    xp: 90,
    attribute: 'intellect',
    difficulty: 2,
    proofPrompt: 'Freshly plated dish beside your kitchen flame.',
    parchmentVariant: 'guild',
  },
  {
    id: 'kind-word',
    title: 'A Kind Word',
    task: 'Compliment a stranger and mean it.',
    xp: 150,
    attribute: 'charisma',
    difficulty: 3,
    proofPrompt: 'Brief witness note describing the exchange.',
    parchmentVariant: 'royal',
  },
  {
    id: 'iron-stair',
    title: 'The Iron Stair',
    task: 'Take the stairs instead of the lift three times.',
    xp: 110,
    attribute: 'strength',
    difficulty: 2,
    proofPrompt: 'Landing photo at the top flight.',
    parchmentVariant: 'charred',
  },
  {
    id: 'atlas-page',
    title: 'A Page of the Atlas',
    task: 'Read twenty uninterrupted pages of a book.',
    xp: 100,
    attribute: 'intellect',
    difficulty: 2,
    proofPrompt: 'Open spread with bookmark resting on the margin.',
    parchmentVariant: 'arcane',
  },
  {
    id: 'hearth-accord',
    title: 'The Hearth Accord',
    task: 'Call an old friend you have not spoken to this month.',
    xp: 160,
    attribute: 'charisma',
    difficulty: 4,
    proofPrompt: 'Duration note and one memory reclaimed.',
    parchmentVariant: 'crimson',
  },
  {
    id: 'anvil-minute',
    title: 'Two Minutes on Iron',
    task: 'Hold a steady plank for ninety full seconds.',
    xp: 140,
    attribute: 'strength',
    difficulty: 3,
    proofPrompt: 'Timer readout showing completion.',
    parchmentVariant: 'charred',
  },
  {
    id: 'alchemist-flask',
    title: 'Measure the Tide',
    task: 'Drink two full liters of clean water before dusk.',
    xp: 80,
    attribute: 'strength',
    difficulty: 1,
    proofPrompt: 'Empty vessel mark on your desk.',
    parchmentVariant: 'aged',
  },
  {
    id: 'lantern-ledger',
    title: 'The Lantern Ledger',
    task: 'Write down three clear goals for tomorrow night.',
    xp: 95,
    attribute: 'intellect',
    difficulty: 1,
    proofPrompt: 'Ink lines on paper or field journal.',
    parchmentVariant: 'guild',
  },
  {
    id: 'cipher-breaker',
    title: 'Unwind the Cipher',
    task: 'Spend thirty minutes learning one unfamiliar skill.',
    xp: 170,
    attribute: 'intellect',
    difficulty: 4,
    proofPrompt: 'Sketch, notes, or finished practice piece.',
    parchmentVariant: 'arcane',
  },
  {
    id: 'quiet-tribute',
    title: 'The Quiet Tribute',
    task: 'Leave an honest thank-you note where it will be found.',
    xp: 115,
    attribute: 'charisma',
    difficulty: 2,
    proofPrompt: 'Folded card sealed and placed.',
    parchmentVariant: 'royal',
  },
  {
    id: 'merchant-road',
    title: 'The Merchant Road',
    task: 'Clear one cluttered surface until bare wood shows.',
    xp: 130,
    attribute: 'intellect',
    difficulty: 3,
    proofPrompt: 'Before-and-after glance of the table.',
    parchmentVariant: 'guild',
  },
  {
    id: 'watchmans-stride',
    title: "Watchman's Stride",
    task: 'Step outside for ten minutes of daylight with no phone.',
    xp: 105,
    attribute: 'strength',
    difficulty: 2,
    proofPrompt: 'Short field note naming three things noticed.',
    parchmentVariant: 'aged',
  },
  {
    id: 'bardic-spark',
    title: 'Keep the Spark',
    task: 'Share one helpful recommendation with a colleague.',
    xp: 125,
    attribute: 'charisma',
    difficulty: 2,
    proofPrompt: 'Confirmation of the tip passed onward.',
    parchmentVariant: 'crimson',
  },
  {
    id: 'crown-of-focus',
    title: 'Crown of Focus',
    task: 'Finish one overdue task you avoided all week.',
    xp: 190,
    attribute: 'intellect',
    difficulty: 5,
    proofPrompt: 'Marked complete in your own ledger.',
    parchmentVariant: 'arcane',
  },
];

export const GARRICK_LINES = {
  greeting: 'Three honest contracts on the board, Ranger. Take your pick.',
  accepted: 'Good choice. The road provides.',
  rejected: 'The guild clerk turned that one back. Try another.',
  judging: 'Let the brass scales weigh your proof.',
  applaud: 'Well earned! A chest rises for the bold.',
  levelUp: 'Look at that fire. Stronger steel for longer roads.',
  shuffled: 'Fresh ink from the guild runners. Read close.',
  streakBonus: 'Six days aflame! First contract today pays ember-bonus XP.',
  authExpired: 'The realm forgot your face. Sign in again.',
  networkDown: 'The road to the realm is washed out. Try again in a moment.',
  waking: 'Waking the realm. Give the hearth lantern a breath.',
  bossSpawn: 'Golden Slime on the floor! Pinch to hurl an orb at it.',
  bossSplit: 'Blast it, the beast split in two! Keep throwing!',
  bossDefeated: 'The Golden Slime falls! Claim that legendary crown.',
  rumors: [
    'Golden slimes were spotted raiding a bakery down on Fifth Street.',
    'The city council taxed teleport circles again. Walkers grin tonight.',
    'Keep a spare coin in your boot. Fae tollkeepers hate exact change.',
    'Fifty years since magic woke up, and nobody fixed the tavern roof.',
    'Old Mara brewed coffee with ember-root. Nobody blinked till Tuesday.',
    'A stray courier falcon has been stealing brass buttons off coats.',
    'If the lanterns flicker purple, someone just finished a relic quest.',
    'Rain only hits the streets where no Ranger completed a morning patrol.',
  ],
};

export const LEGENDARY_BOSS_LOOT: LootItem = {
  id: 'sovereign-slime-crown',
  name: 'Sovereign Slime Crown',
  rarity: 'Legendary',
  stat: 'charisma',
  bonus: 4,
  flavor: 'Forged from a hundred fallen wishes.',
  color: RARITY_COLORS.Legendary.text,
  glowColor: RARITY_COLORS.Legendary.glow,
};

export const LOOT_TABLE: LootItem[] = [
  {
    id: 'emberstep-boots',
    name: 'Emberstep Boots',
    rarity: 'Rare',
    stat: 'strength',
    bonus: 2,
    flavor: 'They remember every road.',
    color: RARITY_COLORS.Rare.text,
    glowColor: RARITY_COLORS.Rare.glow,
  },
  {
    id: 'candle-lens',
    name: "Archivist's Monocle",
    rarity: 'Rare',
    stat: 'intellect',
    bonus: 2,
    flavor: 'Small print surrenders first.',
    color: RARITY_COLORS.Rare.text,
    glowColor: RARITY_COLORS.Rare.glow,
  },
  {
    id: 'gilded-brooch',
    name: 'Hearthsong Brooch',
    rarity: 'Relic',
    stat: 'charisma',
    bonus: 3,
    flavor: 'Crowds hush before you speak.',
    color: RARITY_COLORS.Relic.text,
    glowColor: RARITY_COLORS.Relic.glow,
  },
  {
    id: 'ironbark-bracers',
    name: 'Ironbark Bracers',
    rarity: 'Uncommon',
    stat: 'strength',
    bonus: 1,
    flavor: 'Splinters turn aside politely.',
    color: RARITY_COLORS.Uncommon.text,
    glowColor: RARITY_COLORS.Uncommon.glow,
  },
  {
    id: 'ashen-ledger',
    name: 'Cipherbound Ledger',
    rarity: 'Relic',
    stat: 'intellect',
    bonus: 3,
    flavor: 'Answers dry before the ink.',
    color: RARITY_COLORS.Relic.text,
    glowColor: RARITY_COLORS.Relic.glow,
  },
  {
    id: 'amber-signet',
    name: 'Tavernkeeper Signet',
    rarity: 'Uncommon',
    stat: 'charisma',
    bonus: 1,
    flavor: 'Good for one warm table anywhere.',
    color: RARITY_COLORS.Uncommon.text,
    glowColor: RARITY_COLORS.Uncommon.glow,
  },
  {
    id: 'trail-cloak',
    name: 'Crossroad Cloak',
    rarity: 'Common',
    stat: 'strength',
    bonus: 1,
    flavor: 'Weathered wool, stubborn seams.',
    color: RARITY_COLORS.Common.text,
    glowColor: RARITY_COLORS.Common.glow,
  },
  {
    id: 'silver-compass',
    name: 'Wayfarer Compass',
    rarity: 'Rare',
    stat: 'charisma',
    bonus: 2,
    flavor: 'Points toward good company.',
    color: RARITY_COLORS.Rare.text,
    glowColor: RARITY_COLORS.Rare.glow,
  },
];

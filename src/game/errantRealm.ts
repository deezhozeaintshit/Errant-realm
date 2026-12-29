import * as THREE from 'three';
import * as xb from 'xrblocks';
import { onAuthStateChanged, type Unsubscribe, type User } from 'firebase/auth';
import { SoundEngine } from '../audio/soundEngine.ts';
import { auth, signInWithGooglePopup, signOutFirebase } from '../firebase.ts';
import {
  ApiAuthError,
  ErrantRealmApiClient,
  GOOGLE_CLIENT_ID,
  getBestEffortGeolocation,
  getStoredJwt,
  setStoredJwt,
} from '../services/api.ts';
import {
  hydrateCloudStateForUser,
  markQuestCompletedInCloud,
  saveAcceptedQuest,
  saveLootItemInCloud,
  saveUserProgress,
} from '../services/firestoreService.ts';
import {
  ATTRIBUTE_LABELS,
  GARRICK_LINES,
  LEGENDARY_BOSS_LOOT,
  type LootItem,
  type PlayerState,
  QUEST_POOL,
  type QuestDefinition,
  WORLD_EVENT,
} from './data.ts';
import {
  type ActiveQuest,
  type BossUnitState,
  type ProofVerdict,
  type StreakBonusStatus,
  type WeeklyBossState,
  applyBossHit,
  applyQuestCompletion,
  canAcceptQuest,
  cloneInitialPlayer,
  createAcceptedQuest,
  createInitialBossState,
  dealFreshQuests,
  evaluateDailyStreakBonus,
  getStarterBoardQuests,
  nextRumorIndex,
  rollLootItem,
  simulateProofVerdict,
} from './rules.ts';
import {
  type AmbientParticleSystem,
  type BurstParticle,
  type GarrickRig,
  type GoldenSlimeRig,
  type LanternRig,
  type QuestCardRig,
  type TavernMaterials,
  type TreasureChestRig,
  type XpOrbFlight,
  buildAmbientParticles,
  buildGarrickHologram,
  buildGoldenSlimeRig,
  buildQuestBoard,
  buildQuestCardRig,
  buildTavernTableBase,
  buildTreasureChest,
  createTavernMaterials,
} from '../three/tavernModels.ts';
import {
  type CanvasPanelSurface,
  createCanvasPanelSurface,
  drawLootCardTexture,
  drawQuestCardTexture,
  paintBossHpCanvas,
  paintEventBannerCanvas,
  paintHudCardCanvas,
  paintSpeechBubbleCanvas,
} from '../three/textures.ts';

type DemoPhase =
  | 'tavern'
  | 'report'
  | 'verdict'
  | 'chest_ready'
  | 'chest_opened'
  | 'level_up';

interface FlyingCardAnim {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  control: THREE.Vector3;
  end: THREE.Vector3;
  t: number;
  duration: number;
  texture: THREE.CanvasTexture;
  quest: QuestDefinition;
  reverse?: boolean;
  slotIndex?: number;
}

interface ShuffleAnim {
  rig: QuestCardRig;
  t: number;
  delay: number;
  nextQuest: QuestDefinition;
  swapped: boolean;
}

interface BossOrbProjectile {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  control: THREE.Vector3;
  end: THREE.Vector3;
  t: number;
  duration: number;
  targetId: BossUnitState['id'];
}

interface GoogleIdentityAccounts {
  id: {
    initialize: (cfg: {
      client_id: string;
      callback: (res: { credential?: string }) => void;
      auto_select?: boolean;
    }) => void;
    renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
    prompt: () => void;
  };
}

const TAVERN_OFFSET = new THREE.Vector3(-0.08, -0.52, -1.30);
const HUD_WORLD_LOCAL_TARGET = new THREE.Vector3(-0.82, 0.68, 0.14);
const QUEST_LOG_LOCAL_POS = new THREE.Vector3(-0.82, 0.22, 0.16);
const STREAK_CLAIMED_KEY = 'errant_realm_streak_claimed_date';

// Pre-allocated scratch vectors to avoid GC pressure in render loop
const _tmpCamPos = new THREE.Vector3();
const _tmpLocalPos = new THREE.Vector3();
const _tmpWorldPos = new THREE.Vector3();
const _tmpRayOrigin = new THREE.Vector3();
const _tmpRayDir = new THREE.Vector3();
const _tmpDragHit = new THREE.Vector3();
const _tmpPlane = new THREE.Plane();
const _tmpQuat = new THREE.Quaternion();
const _tmpColor = new THREE.Color();

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export class ErrantRealmScript extends xb.Script {
  private sound = new SoundEngine();
  private api!: ErrantRealmApiClient;

  // Demo mode defaults false for real backend, user can toggle right on the credit card!
  private demoMode = false;
  private isWakingRealm = false;
  private networkOffline = false;
  private authRequired = false;
  private authStatusText = '';

  // Firebase Auth & Firestore Cloud Save state
  private firebaseAuthReady = false;
  private firebaseUser: User | null = null;
  private firebaseDisplayName = 'Ranger';
  private firebaseStreakClaimedDate = '';
  private bossDefeatedCount = 0;
  private authUnsubscribe: Unsubscribe | null = null;
  private signOutDomBtnEl: HTMLButtonElement | null = null;

  private player: PlayerState = cloneInitialPlayer();
  private displayedXp = 340;
  private displayedLevel = 7;
  private phase: DemoPhase = 'tavern';
  private streakBonus: StreakBonusStatus = evaluateDailyStreakBonus(6, false);

  private acceptedQuests: ActiveQuest[] = [];
  private ownedInventory: LootItem[] = [];
  private inventoryVisible = false;
  private selectedQuestId: string | null = null;
  private currentVerdict: ProofVerdict | null = null;
  private verdictDisplayPct = 0;
  private verdictTimer = 0;
  private verdictStamped = false;
  private lastTickPct = -1;

  private pendingLoot: LootItem | null = null;
  private chestOpenProgress = 0;
  private chestMaterializeProgress = 0;
  private chestTargetOpen = false;
  private lootRevealTimer = 0;
  private levelUpTimer = 0;
  private rumorIndex = -1;
  private customRumors: string[] = [];

  private garrickMood: 'idle' | 'nod' | 'shake' | 'applaud' | 'speak' = 'idle';
  private garrickAnimTimer = 0;
  private speechText: string = GARRICK_LINES.greeting;

  private hoveredObject: THREE.Object3D | null = null;
  private isDraggingBoard = false;
  private dragOffset = new THREE.Vector3();
  private dragPlaneY = 0;
  private activeDragController: THREE.Object3D | null = null;

  private initialAnchorPos = new THREE.Vector3(0, 1.02, -1.28);
  private targetRootPos = new THREE.Vector3(0, 1.02, -1.28);
  private elapsed = 0;
  private disposed = false;
  private roomAnchored = false;

  // Scene graph refs
  private mats!: TavernMaterials;
  private tavernRoot!: THREE.Group;
  private boardGroup!: THREE.Group;
  private boardDragHandle!: THREE.Mesh;
  private cardAnchors: THREE.Vector3[] = [];
  private cardRigs: QuestCardRig[] = [];
  private lantern!: LanternRig;
  private garrick!: GarrickRig;
  private chest!: TreasureChestRig;
  private ambientParticles!: AmbientParticleSystem;
  private burstParticles: BurstParticle[] = [];
  private xpOrbs: XpOrbFlight[] = [];
  private flyingCards: FlyingCardAnim[] = [];
  private shuffleAnims: ShuffleAnim[] = [];
  private levelUpPillar: THREE.Mesh | null = null;
  private levelUpLight: THREE.PointLight | null = null;
  private inventoryRowGroup!: THREE.Group;
  private inventoryTextures: THREE.CanvasTexture[] = [];

  // Weekly Boss: Golden Slime on the floor
  private bossState: WeeklyBossState = createInitialBossState();
  private bossRoot!: THREE.Group;
  private bossRigs: Map<BossUnitState['id'], GoldenSlimeRig> = new Map();
  private bossHpCards: Map<
    BossUnitState['id'],
    { surface: CanvasPanelSurface; title: string; hp: number; maxHp: number }
  > = new Map();
  private bossOrbs: BossOrbProjectile[] = [];
  private bossLootMesh: THREE.Mesh | null = null;
  private bossLootTex: THREE.CanvasTexture | null = null;

  // Shared burst geometry/materials
  private coinGeo!: THREE.CylinderGeometry;
  private sparkGeo!: THREE.OctahedronGeometry;
  private orbGeo!: THREE.SphereGeometry;
  private goldBurstMat!: THREE.MeshStandardMaterial;
  private emberBurstMat!: THREE.MeshBasicMaterial;
  private purpleBurstMat!: THREE.MeshBasicMaterial;

  // Crisp high-DPI CanvasTexture display panels (eliminates small SDF blur/clipping)
  private hudSurface!: CanvasPanelSurface;
  private hudStreakOverride: string | undefined;
  private hudLevelUpVisible = false;
  private hudLastDrawnXp = -1;

  private eventBannerSurface!: CanvasPanelSurface;
  private eventBannerTitle: string = WORLD_EVENT.banner;
  private eventBannerActiveText: string = WORLD_EVENT.banner;
  private lastBannerDrawTime = -1;

  private speechSurface!: CanvasPanelSurface;
  private speechAccentHex = '#9b5cff';

  private questLogCard!: xb.UICard;
  private questLogListPanel!: xb.UIPanel;
  private questLogEmptyText!: xb.UIText;

  private reportCard!: xb.UICard;
  private reportTitleText!: xb.UIText;
  private reportTaskText!: xb.UIText;
  private reportPromptText!: xb.UIText;
  private reportSubmitBtn!: xb.UIButton;
  private reportDeepLinkPanel!: xb.UIPanel;
  private reportCopyBtn!: xb.UIButton;
  private verdictPanel!: xb.UIPanel;
  private verdictScoreText!: xb.UIText;
  private verdictBar!: xb.UIProgress;
  private verdictSummaryText!: xb.UIText;
  private verdictStampBadge!: xb.UIPanel;
  private verdictStampText!: xb.UIText;

  private signInSpatialCard!: xb.UICard;
  private signInStatusText!: xb.UIText;
  private boardActionsCard!: xb.UICard;
  private chestHintCard!: xb.UICard;
  private creditCard!: xb.UICard;
  private demoToggleBtn!: xb.UIButton;

  // DOM overlays (GIS Sign-In box + top-right Reset/Audio/Boss controls)
  private domOverlayEl: HTMLDivElement | null = null;
  private domSignInEl: HTMLDivElement | null = null;
  private domGisBtnHost: HTMLDivElement | null = null;
  private domSignInStatusEl: HTMLDivElement | null = null;
  private muteBtnEl: HTMLButtonElement | null = null;
  private demoDomBtnEl: HTMLButtonElement | null = null;

  private keydownHandler = (e: KeyboardEvent) => this.handleKeyDown(e);
  private pointerUnlockHandler = () => this.sound.unlock();
  private pointerUpHandler = () => {
    if (this.isDraggingBoard) {
      this.isDraggingBoard = false;
      this.activeDragController = null;
    }
  };

  init(): void {
    this.api = new ErrantRealmApiClient(() => this.handleUnauthorized());

    // Check daily streak claimed status in localStorage
    const alreadyClaimed = this.readStreakClaimedToday();
    this.streakBonus = evaluateDailyStreakBonus(this.player.streakDays, alreadyClaimed);

    this.configureSpatialTheme();
    this.setupLighting();

    const r = xb.core.renderer;
    const maxAniso =
      r && 'capabilities' in r ? Math.min(4, r.capabilities.getMaxAnisotropy()) : 4;
    this.mats = createTavernMaterials(maxAniso);

    this.coinGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.004, 10);
    this.sparkGeo = new THREE.OctahedronGeometry(0.01, 0);
    this.orbGeo = new THREE.SphereGeometry(0.022, 12, 10);
    this.goldBurstMat = new THREE.MeshStandardMaterial({
      color: 0xffd56a,
      emissive: 0xe69f1f,
      emissiveIntensity: 0.9,
      metalness: 0.85,
      roughness: 0.2,
    });
    this.emberBurstMat = new THREE.MeshBasicMaterial({ color: 0xe8732a });
    this.purpleBurstMat = new THREE.MeshBasicMaterial({ color: 0x9b5cff });

    const userY = typeof xb.user.height === 'number' && xb.user.height > 0.5 ? xb.user.height : 1.6;
    this.initialAnchorPos.set(TAVERN_OFFSET.x, userY + TAVERN_OFFSET.y, TAVERN_OFFSET.z);
    this.targetRootPos.copy(this.initialAnchorPos);

    this.tavernRoot = new THREE.Group();
    this.tavernRoot.name = 'Errant Realm Tavern Corner';
    this.tavernRoot.position.copy(this.initialAnchorPos);
    this.add(this.tavernRoot);

    // Build tabletop leather mat, mug, candle, wax stamper
    this.tavernRoot.add(buildTavernTableBase(this.mats));

    // Build wooden quest board + hanging lantern
    const boardBuilt = buildQuestBoard(this.mats);
    this.boardGroup = boardBuilt.group;
    this.boardGroup.position.set(-0.04, 0, -0.06);
    this.boardDragHandle = boardBuilt.dragHandle;
    this.lantern = boardBuilt.lantern;
    this.cardAnchors = boardBuilt.cardAnchors;
    this.tavernRoot.add(this.boardGroup);

    // Instant placeholder/starter quest cards so the scene NEVER blocks on the network
    const starters = getStarterBoardQuests();
    starters.forEach((quest, idx) => {
      const rig = buildQuestCardRig(quest, idx, this.cardAnchors[idx], this.mats);
      this.cardRigs.push(rig);
      this.boardGroup.add(rig.group);
    });

    // Garrick the Tavern Keeper hologram beside the board
    this.garrick = buildGarrickHologram(this.mats);
    this.garrick.group.position.set(0.68, 0, 0.02);
    this.garrick.group.rotation.y = -0.34;
    this.tavernRoot.add(this.garrick.group);

    // Treasure Chest (hidden until verdict succeeds)
    this.chest = buildTreasureChest(this.mats);
    this.chest.group.position.set(-0.02, 0.014, 0.28);
    this.tavernRoot.add(this.chest.group);

    // Floating Inventory Row group (lifted cleanly above chest lid & rising loot card)
    this.inventoryRowGroup = new THREE.Group();
    this.inventoryRowGroup.name = 'Inventory Loot Row';
    this.inventoryRowGroup.position.set(-0.04, 0.58, 0.44);
    this.inventoryRowGroup.visible = false;
    this.tavernRoot.add(this.inventoryRowGroup);

    // Ambient dust & embers
    this.ambientParticles = buildAmbientParticles(78);
    this.tavernRoot.add(this.ambientParticles.points);

    // Level-up golden light pillar
    this.levelUpPillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.42, 1.5, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xf2c96b,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.levelUpPillar.position.set(-0.02, 0.72, 0.14);
    this.levelUpPillar.visible = false;
    this.levelUpPillar.xb = { pointerEvents: 'none' };
    this.tavernRoot.add(this.levelUpPillar);

    this.levelUpLight = new THREE.PointLight(0xffd26b, 0, 4.5, 1.5);
    this.levelUpLight.position.set(-0.02, 0.65, 0.25);
    this.tavernRoot.add(this.levelUpLight);

    // Weekly Boss: Golden Slime spawned on clear floor beside the tavern table (off the ottoman!)
    this.bossRoot = new THREE.Group();
    this.bossRoot.name = 'Weekly Boss Golden Slime Root';
    this.bossRoot.position.set(0.68, 0.0, -1.62);
    this.add(this.bossRoot);
    this.spawnGoldenSlimeBoss();

    // Build all XR Blocks Spatial UI Cards (fixed generous lineHeight & padding!)
    this.buildSpatialHUD();
    this.buildEventBanner();
    this.buildSpeechBubble();
    this.buildQuestLog();
    this.buildMissionReportCard();
    this.buildSignInSpatialCard();
    this.buildBoardActions();
    this.buildChestHintCard();
    this.buildCreditCard();

    // Mount subtle DOM overlay (Reset View, Audio, Demo Mode, GIS Sign-In card)
    this.mountDomOverlay();

    window.addEventListener('keydown', this.keydownHandler);
    window.addEventListener('pointerdown', this.pointerUnlockHandler, { passive: true });
    window.addEventListener('pointerup', this.pointerUpHandler, { passive: true });

    this.syncBodyState();
    this.exposeTestHook();

    // Subscribe to Firebase Auth state (gates all Firestore reads/writes)
    this.authUnsubscribe = onAuthStateChanged(auth, (user) => {
      if (this.disposed) return;
      this.firebaseAuthReady = true;
      this.firebaseUser = user;
      if (this.signOutDomBtnEl) {
        this.signOutDomBtnEl.style.display = user ? 'inline-flex' : 'none';
        if (user) {
          this.signOutDomBtnEl.textContent = `Sign Out (${user.displayName?.split(' ')[0] ?? 'Cloud'})`;
        }
      }
      if (user) {
        this.firebaseDisplayName = user.displayName || 'Ranger';
        this.hideSignInCard();
        void this.syncFromFirebaseUser(user);
      } else {
        this.syncBodyState();
      }
    });

    // Start live auth/data bootstrap WITHOUT blocking scene paint
    this.bootstrapBackendOrAuth();
    this.tryAnchorToPhysicalSurface();

    // Re-paint crisp canvas panels once Google Fonts (Cinzel/Inter) finish loading
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (this.disposed) return;
        this.redrawHudCanvas();
        paintEventBannerCanvas(this.eventBannerSurface, this.eventBannerActiveText, '#e6b850');
        paintSpeechBubbleCanvas(this.speechSurface, this.speechText, this.speechAccentHex);
        for (const [id, hp] of this.bossHpCards.entries()) {
          const title = id === 'prime' ? 'GOLDEN SLIME · WEEKLY BOSS' : 'MINI GOLDEN SLIME';
          paintBossHpCanvas(hp.surface, title, hp.hp, hp.maxHp);
        }
      });
    }
  }

  private configureSpatialTheme(): void {
    xb.ui.setTheme({
      styles: {
        ...xb.ui.theme.styles,
        surface: {
          backgroundColor: 'rgba(22, 17, 13, 0.96)',
          borderColor: '#c9973b',
          borderWidth: 2,
          borderRadius: 12,
        },
        text: {
          color: '#efe2c4',
        },
        button: {
          backgroundColor: '#302318',
          color: '#f5d996',
          borderColor: '#c9973b',
          borderWidth: 1.5,
          borderRadius: 8,
          ':hover': { backgroundColor: '#453120', borderColor: '#f2c96b' },
          ':active': { backgroundColor: '#5c3f26' },
          ':disabled': { opacity: 0.45 },
        },
        progress: {
          backgroundColor: '#2d2219',
          color: '#d9a441',
          borderRadius: 6,
        },
      },
    });
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xa4b4cc, 0x3b281a, 1.45);
    this.add(hemi);

    const key = new THREE.DirectionalLight(0xffdcb0, 1.75);
    key.position.set(1.6, 2.8, 1.8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.4;
    key.shadow.camera.far = 8;
    const d = 2.0;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    this.add(key);

    const rim = new THREE.DirectionalLight(0xa374ff, 0.65);
    rim.position.set(-1.4, 1.6, -2.5);
    this.add(rim);
  }

  private readStreakClaimedToday(): boolean {
    try {
      return window.localStorage.getItem(STREAK_CLAIMED_KEY) === todayKey();
    } catch {
      return false;
    }
  }

  private markStreakClaimedToday(): void {
    try {
      window.localStorage.setItem(STREAK_CLAIMED_KEY, todayKey());
    } catch {
      // ignore storage errors
    }
  }

  private async tryAnchorToPhysicalSurface(): Promise<void> {
    if (!xb.world?.placeOnHorizontalSurface) return;
    if (!xb.core.renderer?.xr?.isPresenting) return;
    await this.anchorTavernToPlane();
  }

  private async anchorTavernToPlane(): Promise<void> {
    if (this.roomAnchored || this.disposed) return;
    try {
      const dummy = new THREE.Object3D();
      const placed = await xb.world.placeOnHorizontalSurface(dummy, { seconds: 8 });
      if (placed && !this.disposed) {
        this.roomAnchored = true;
        this.targetRootPos.copy(dummy.position);
        this.initialAnchorPos.copy(dummy.position);
        this.setSpeech('Tavern anchored to your table. Ready when you are.', '#c9973b');
      }
    } catch {
      // Graceful fallback on desktop simulator
    }
  }

  override onXRSessionStarted(): void {
    this.roomAnchored = false;
    this.anchorTavernToPlane();
  }

  // --- Spatial UI Builders (generous padding, explicit px lineHeight, zero clipping!) ---

  private redrawHudCanvas(): void {
    if (!this.hudSurface) return;
    paintHudCardCanvas(this.hudSurface, this.player, this.displayedXp, this.streakBonus, {
      levelUp: this.hudLevelUpVisible,
      streakTextOverride: this.hudStreakOverride,
    });
    this.hudLastDrawnXp = Math.round(this.displayedXp);
  }

  private buildSpatialHUD(): void {
    this.hudSurface = createCanvasPanelSurface(640, 480, 0.54, 0.405, 4);
    this.hudSurface.mesh.name = 'Player HUD Card';
    this.hudSurface.mesh.position.copy(HUD_WORLD_LOCAL_TARGET);
    this.hudSurface.mesh.rotation.y = 0.24;
    this.hudSurface.mesh.xb = { pointerEvents: 'none' };
    this.tavernRoot.add(this.hudSurface.mesh);
    this.redrawHudCanvas();
  }

  private buildEventBanner(): void {
    this.eventBannerSurface = createCanvasPanelSurface(1440, 128, 1.18, 0.105, 4);
    this.eventBannerSurface.mesh.name = 'World Event Banner';
    this.eventBannerSurface.mesh.position.set(-0.02, 0.99, -0.02);
    this.eventBannerSurface.mesh.xb = { pointerEvents: 'none' };
    this.tavernRoot.add(this.eventBannerSurface.mesh);
    this.eventBannerActiveText = this.eventBannerTitle;
    paintEventBannerCanvas(this.eventBannerSurface, this.eventBannerActiveText, '#e6b850');
  }

  private buildSpeechBubble(): void {
    this.speechSurface = createCanvasPanelSurface(760, 260, 0.56, 0.195, 4);
    this.speechSurface.mesh.name = 'Garrick Speech Bubble';
    this.speechSurface.mesh.position.set(0.76, 0.80, 0.06);
    this.speechSurface.mesh.rotation.y = -0.32;
    this.speechSurface.mesh.xb = { pointerEvents: 'none' };
    this.tavernRoot.add(this.speechSurface.mesh);
    paintSpeechBubbleCanvas(this.speechSurface, this.speechText, this.speechAccentHex);
  }

  private buildQuestLog(): void {
    this.questLogEmptyText = new xb.UIText({
      text: 'Pinch or click a quest card\non the board to accept it.',
      style: {
        fontSize: 15,
        lineHeight: '22px',
        color: '#cbb896',
        textAlign: 'center',
        flexShrink: 0,
      },
    });

    this.questLogListPanel = new xb.UIPanel({
      style: { width: '100%', flexDirection: 'column', gap: 8, flexShrink: 0 },
      children: [this.questLogEmptyText],
    });

    this.questLogCard = new xb.UICard({
      size: { width: 0.48, height: 'auto' },
      style: {
        flexDirection: 'column',
        gap: 10,
        padding: 18,
        backgroundColor: 'rgba(22, 17, 13, 0.96)',
        borderColor: '#9e762a',
        borderWidth: 2,
        borderRadius: 12,
      },
      children: [
        new xb.UIPanel({
          style: {
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexShrink: 0,
          },
          children: [
            new xb.UIText({
              text: 'QUEST LOG',
              style: { fontSize: 16, lineHeight: '22px', fontWeight: 'bold', color: '#f2c96b', flexShrink: 0 },
            }),
            new xb.UIText({
              text: 'WAX SEALED',
              style: { fontSize: 12, lineHeight: '18px', fontWeight: 'bold', color: '#e0635a', flexShrink: 0 },
            }),
          ],
        }),
        this.questLogListPanel,
      ],
    });
    this.questLogCard.name = 'Quest Log Card';
    this.questLogCard.position.copy(QUEST_LOG_LOCAL_POS);
    this.questLogCard.rotation.y = 0.24;
    this.tavernRoot.add(this.questLogCard);
  }

  private refreshQuestLogUI(): void {
    const existing = [...this.questLogListPanel.children];
    for (const child of existing) {
      this.questLogListPanel.remove(child);
    }

    if (this.acceptedQuests.length === 0) {
      this.questLogListPanel.add(this.questLogEmptyText);
      return;
    }

    for (const q of this.acceptedQuests) {
      const isDone = q.status === 'completed';
      const stampColor = isDone ? '#c9973b' : '#9b1f22';
      const stampLabel = isDone ? 'COMPLETE' : 'ACCEPTED';

      const rowBtn = new xb.UIButton({
        ariaLabel: `Open quest ${q.title}`,
        onClick: () => {
          if (isDone) return;
          this.openMissionReport(q.id);
        },
        style: {
          width: '100%',
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: 12,
          gap: 10,
          backgroundColor: isDone ? 'rgba(42, 34, 22, 0.78)' : 'rgba(235, 219, 184, 0.98)',
          borderColor: isDone ? '#9e762a' : '#85602a',
          borderWidth: 1.5,
          borderRadius: 8,
          flexShrink: 0,
        },
        children: [
          new xb.UIPanel({
            style: { flexDirection: 'column', alignItems: 'flex-start', flexGrow: 1, flexBasis: 0, gap: 2 },
            children: [
              new xb.UIText({
                text: q.title,
                style: {
                  fontSize: 16,
                  lineHeight: '22px',
                  fontWeight: 'bold',
                  color: isDone ? '#cab896' : '#1b1109',
                  flexShrink: 0,
                },
              }),
              new xb.UIText({
                text: `${q.xp} XP · ${ATTRIBUTE_LABELS[q.attribute]}`,
                style: {
                  fontSize: 13,
                  lineHeight: '18px',
                  color: isDone ? '#9c8a6c' : '#4a3118',
                  flexShrink: 0,
                },
              }),
            ],
          }),
          new xb.UIPanel({
            style: {
              paddingLeft: 9,
              paddingRight: 9,
              paddingTop: 5,
              paddingBottom: 5,
              backgroundColor: stampColor,
              borderRadius: 4,
              flexShrink: 0,
            },
            children: [
              new xb.UIText({
                text: stampLabel,
                style: { fontSize: 12, lineHeight: '16px', fontWeight: 'bold', color: '#fff3da', flexShrink: 0 },
              }),
            ],
          }),
        ],
      });

      this.questLogListPanel.add(rowBtn);
    }
  }

  private buildMissionReportCard(): void {
    this.reportTitleText = new xb.UIText({
      text: 'The Morning Patrol',
      style: {
        fontSize: 24,
        lineHeight: '30px',
        fontWeight: 'bold',
        color: '#1b1109',
        textAlign: 'center',
        flexShrink: 0,
      },
    });
    this.reportTaskText = new xb.UIText({
      text: 'Walk 2,000 steps before noon.',
      style: { fontSize: 17, lineHeight: '24px', color: '#362211', textAlign: 'center', flexShrink: 0 },
    });
    this.reportPromptText = new xb.UIText({
      text: 'Proof expected: Step counter snapshot.',
      style: { fontSize: 14, lineHeight: '20px', color: '#5c3c1b', textAlign: 'center', flexShrink: 0 },
    });

    this.reportSubmitBtn = new xb.UIButton({
      label: 'SUBMIT PROOF',
      ariaLabel: 'Submit quest proof',
      onClick: () => this.submitSelectedProof(),
      style: {
        width: '100%',
        paddingTop: 14,
        paddingBottom: 14,
        fontSize: 18,
        fontWeight: 'bold',
        backgroundColor: '#8c2224',
        borderColor: '#f2c96b',
        borderWidth: 2,
        color: '#fff4dc',
        borderRadius: 8,
        flexShrink: 0,
        ':hover': { backgroundColor: '#a82a2d' },
      },
    });

    // Production Mode phone-capture deep-link panel (never fakes a DM verdict in live mode!)
    this.reportCopyBtn = new xb.UIButton({
      label: 'COPY DEEP LINK',
      ariaLabel: 'Copy mobile app proof deep link',
      onClick: () => this.copyProofDeepLink(),
      style: {
        width: '100%',
        paddingTop: 10,
        paddingBottom: 10,
        fontSize: 15,
        fontWeight: 'bold',
        backgroundColor: '#2f2214',
        borderColor: '#d9a441',
        borderWidth: 2,
        color: '#f7d991',
        borderRadius: 6,
        flexShrink: 0,
      },
    });
    this.reportDeepLinkPanel = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'column',
        gap: 8,
        padding: 14,
        backgroundColor: '#1b1411',
        borderColor: '#d9a441',
        borderWidth: 2,
        borderRadius: 8,
        flexShrink: 0,
      },
      children: [
        new xb.UIText({
          text: 'CAPTURE PROOF IN PHONE APP',
          style: {
            fontSize: 13,
            lineHeight: '18px',
            fontWeight: 'bold',
            color: '#f2c96b',
            textAlign: 'center',
            flexShrink: 0,
          },
        }),
        new xb.UIText({
          text: 'Live proofs are photographed and verified in the Errant Realm mobile app. Copy the link below to open this contract on your phone.',
          style: {
            fontSize: 14,
            lineHeight: '20px',
            color: '#e5d4b3',
            textAlign: 'center',
            flexShrink: 0,
          },
        }),
        this.reportCopyBtn,
      ],
    });
    this.reportDeepLinkPanel.visible = false;

    // Demo Mode AI Dungeon Master Verdict section
    this.verdictScoreText = new xb.UIText({
      text: 'CONFIDENCE  0%',
      style: {
        fontSize: 22,
        lineHeight: '28px',
        fontWeight: 'bold',
        color: '#b88aff',
        textAlign: 'center',
        flexShrink: 0,
      },
    });
    this.verdictBar = new xb.UIProgress({
      ariaLabel: 'Dungeon Master confidence score',
      min: 0,
      max: 100,
      value: 0,
      style: { width: '100%', height: 16, backgroundColor: '#2d2118', borderRadius: 6, flexShrink: 0 },
    });
    this.verdictSummaryText = new xb.UIText({
      text: 'Weighing your proof...',
      style: { fontSize: 15, lineHeight: '22px', color: '#efe2c4', textAlign: 'center', flexShrink: 0 },
    });
    this.verdictStampText = new xb.UIText({
      text: 'SUCCESS',
      style: {
        fontSize: 22,
        lineHeight: '28px',
        fontWeight: 'bold',
        color: '#1b1207',
        textAlign: 'center',
        flexShrink: 0,
      },
    });
    this.verdictStampBadge = new xb.UIPanel({
      style: {
        width: '100%',
        paddingTop: 10,
        paddingBottom: 10,
        backgroundColor: '#f2c96b',
        borderColor: '#7a520c',
        borderWidth: 2,
        borderRadius: 6,
        justifyContent: 'center',
        alignItems: 'center',
        flexShrink: 0,
      },
      children: [this.verdictStampText],
    });
    this.verdictStampBadge.visible = false;

    this.verdictPanel = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'column',
        gap: 10,
        padding: 14,
        backgroundColor: '#1b1411',
        borderColor: '#9b5cff',
        borderWidth: 2,
        borderRadius: 8,
        flexShrink: 0,
      },
      children: [
        new xb.UIText({
          text: 'AI DUNGEON MASTER VERDICT',
          style: {
            fontSize: 13,
            lineHeight: '18px',
            fontWeight: 'bold',
            color: '#c49bff',
            textAlign: 'center',
            flexShrink: 0,
          },
        }),
        this.verdictScoreText,
        this.verdictBar,
        this.verdictSummaryText,
        this.verdictStampBadge,
      ],
    });
    this.verdictPanel.visible = false;

    const closeBtn = new xb.UIButton({
      label: 'CLOSE',
      ariaLabel: 'Close mission report',
      onClick: () => {
        this.reportCard.visible = false;
        if (this.phase === 'report') this.phase = 'tavern';
        this.syncBodyState();
      },
      style: {
        width: '100%',
        paddingTop: 9,
        paddingBottom: 9,
        fontSize: 14,
        backgroundColor: '#3a2b1e',
        color: '#efe2c4',
        borderColor: '#8c6932',
        borderWidth: 1.5,
        borderRadius: 6,
        flexShrink: 0,
      },
    });

    this.reportCard = new xb.UICard({
      size: { width: 0.50, height: 'auto' },
      style: {
        flexDirection: 'column',
        gap: 12,
        padding: 20,
        backgroundColor: '#ecdab5',
        borderColor: '#7a5219',
        borderWidth: 3,
        borderRadius: 12,
      },
      children: [
        new xb.UIText({
          text: 'MISSION REPORT',
          style: {
            fontSize: 13,
            lineHeight: '18px',
            fontWeight: 'bold',
            color: '#8a2326',
            textAlign: 'center',
            flexShrink: 0,
          },
        }),
        this.reportTitleText,
        this.reportTaskText,
        this.reportPromptText,
        this.reportSubmitBtn,
        this.reportDeepLinkPanel,
        this.verdictPanel,
        closeBtn,
      ],
    });
    this.reportCard.name = 'Mission Report Card';
    this.reportCard.position.set(-0.04, 0.39, 0.38);
    this.reportCard.visible = false;
    this.tavernRoot.add(this.reportCard);
  }

  private buildSignInSpatialCard(): void {
    this.signInStatusText = new xb.UIText({
      text: 'Sign in via the Google panel at upper left\nor switch to Demo Mode on the credit card.',
      style: { fontSize: 14, lineHeight: '20px', color: '#e0cfa9', textAlign: 'center', flexShrink: 0 },
    });
    this.signInSpatialCard = new xb.UICard({
      size: { width: 0.52, height: 'auto' },
      style: {
        flexDirection: 'column',
        gap: 8,
        padding: 18,
        backgroundColor: 'rgba(20, 15, 13, 0.96)',
        borderColor: '#d9a441',
        borderWidth: 2,
        borderRadius: 12,
      },
      children: [
        new xb.UIText({
          text: 'SIGN IN WITH GOOGLE',
          style: {
            fontSize: 17,
            lineHeight: '24px',
            fontWeight: 'bold',
            color: '#f2c96b',
            textAlign: 'center',
            flexShrink: 0,
          },
        }),
        this.signInStatusText,
      ],
    });
    this.signInSpatialCard.name = 'Sign In Status Card';
    this.signInSpatialCard.position.set(-0.04, 0.44, 0.42);
    this.signInSpatialCard.visible = false;
    this.tavernRoot.add(this.signInSpatialCard);
  }

  private buildBoardActions(): void {
    const newQuestsBtn = new xb.UIButton({
      label: 'NEW QUESTS',
      ariaLabel: 'Deal three new quests',
      onClick: () => this.handleNewQuestsAction(),
      style: {
        paddingLeft: 20,
        paddingRight: 20,
        paddingTop: 10,
        paddingBottom: 10,
        fontSize: 16,
        fontWeight: 'bold',
        backgroundColor: '#2d2015',
        borderColor: '#d9a441',
        borderWidth: 2,
        color: '#f7d991',
        borderRadius: 8,
        ':hover': { backgroundColor: '#43301f', borderColor: '#ffe099' },
      },
    });

    const inventoryBtn = new xb.UIButton({
      label: 'INVENTORY',
      ariaLabel: 'Toggle owned loot inventory',
      onClick: () => this.toggleInventoryRow(),
      style: {
        paddingLeft: 18,
        paddingRight: 18,
        paddingTop: 10,
        paddingBottom: 10,
        fontSize: 16,
        fontWeight: 'bold',
        backgroundColor: '#231b26',
        borderColor: '#9b5cff',
        borderWidth: 2,
        color: '#d8beff',
        borderRadius: 8,
        ':hover': { backgroundColor: '#33243b', borderColor: '#c299ff' },
      },
    });

    this.boardActionsCard = new xb.UICard({
      size: { width: 'auto', height: 'auto' },
      appearance: 'none',
      style: { flexDirection: 'row', gap: 12 },
      children: [newQuestsBtn, inventoryBtn],
    });
    this.boardActionsCard.name = 'Board Actions';
    this.boardActionsCard.position.set(-0.04, 0.082, 0.14);
    this.boardActionsCard.rotation.x = -0.35;
    this.tavernRoot.add(this.boardActionsCard);
  }

  private buildChestHintCard(): void {
    this.chestHintCard = new xb.UICard({
      size: { width: 'auto', height: 'auto' },
      style: {
        padding: 10,
        paddingLeft: 16,
        paddingRight: 16,
        backgroundColor: 'rgba(28, 20, 11, 0.96)',
        borderColor: '#f2c96b',
        borderWidth: 2,
        borderRadius: 8,
      },
      children: [
        new xb.UIButton({
          label: 'OPEN CHEST',
          ariaLabel: 'Open treasure chest',
          onClick: () => this.openTreasureChest(),
          style: {
            backgroundColor: '#805712',
            borderColor: '#f7d991',
            borderWidth: 1.5,
            color: '#fff4d6',
            fontSize: 16,
            fontWeight: 'bold',
            paddingLeft: 16,
            paddingRight: 16,
            paddingTop: 8,
            paddingBottom: 8,
            borderRadius: 6,
          },
        }),
      ],
    });
    this.chestHintCard.name = 'Open Chest Prompt';
    this.chestHintCard.position.set(-0.02, 0.36, 0.32);
    this.chestHintCard.visible = false;
    this.tavernRoot.add(this.chestHintCard);
  }

  private buildCreditCard(): void {
    this.demoToggleBtn = new xb.UIButton({
      label: this.demoMode ? 'DEMO MODE: ON' : 'DEMO MODE: OFF',
      ariaLabel: 'Toggle Demo Mode',
      onClick: () => this.toggleDemoMode(),
      style: {
        paddingLeft: 10,
        paddingRight: 10,
        paddingTop: 6,
        paddingBottom: 6,
        fontSize: 12,
        fontWeight: 'bold',
        backgroundColor: this.demoMode ? '#6b4710' : '#2a2018',
        borderColor: this.demoMode ? '#f7d991' : '#7a5f32',
        borderWidth: 1.5,
        color: '#f2d590',
        borderRadius: 5,
        flexShrink: 0,
      },
    });

    this.creditCard = new xb.UICard({
      size: { width: 0.48, height: 'auto' },
      style: {
        flexDirection: 'column',
        alignItems: 'center',
        gap: 8,
        paddingTop: 14,
        paddingBottom: 14,
        paddingLeft: 18,
        paddingRight: 18,
        backgroundColor: 'rgba(20, 15, 12, 0.95)',
        borderColor: '#a67b36',
        borderWidth: 2,
        borderRadius: 10,
      },
      children: [
        new xb.UIText({
          text: 'Errant Realm by Beatshredder Digital.',
          style: { fontSize: 18, lineHeight: '24px', color: '#ebd8b2', textAlign: 'center', flexShrink: 0 },
        }),
        this.demoToggleBtn,
      ],
    });
    this.creditCard.name = 'Credit Card';
    this.creditCard.position.set(0.60, 0.095, 0.34);
    this.creditCard.rotation.x = -0.28;
    this.creditCard.rotation.y = -0.24;
    this.tavernRoot.add(this.creditCard);
  }

  private mountDomOverlay(): void {
    // Top-right minimal controls
    const container = document.createElement('div');
    container.className = 'er-overlay-controls';

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'er-btn-subtle';
    resetBtn.textContent = 'Reset View';
    resetBtn.setAttribute('aria-label', 'Reset View');
    resetBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.resetView();
    });

    const bossBtn = document.createElement('button');
    bossBtn.type = 'button';
    bossBtn.className = 'er-btn-gold';
    bossBtn.textContent = 'Throw Orb at Boss';
    bossBtn.setAttribute('aria-label', 'Throw quest-completion orb at Golden Slime boss');
    bossBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.throwOrbAtBoss();
    });

    const demoBtn = document.createElement('button');
    demoBtn.type = 'button';
    demoBtn.className = 'er-btn-gold';
    demoBtn.textContent = 'Demo Mode: Off';
    demoBtn.setAttribute('aria-label', 'Toggle Demo Mode');
    demoBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.toggleDemoMode();
    });
    this.demoDomBtnEl = demoBtn;

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'er-btn-subtle';
    muteBtn.textContent = 'Audio On';
    muteBtn.setAttribute('aria-label', 'Toggle synthesized sound');
    muteBtn.addEventListener('click', () => {
      this.sound.unlock();
      const next = !this.sound.isMuted();
      this.sound.setMuted(next);
      muteBtn.textContent = next ? 'Audio Off' : 'Audio On';
    });
    this.muteBtnEl = muteBtn;

    const signOutBtn = document.createElement('button');
    signOutBtn.type = 'button';
    signOutBtn.className = 'er-btn-subtle';
    signOutBtn.textContent = 'Sign Out';
    signOutBtn.style.display = 'none';
    signOutBtn.setAttribute('aria-label', 'Sign out of Firebase');
    signOutBtn.addEventListener('click', () => {
      this.sound.unlock();
      void signOutFirebase().catch((err) => {
        console.error('[ErrantRealm] Firebase sign-out failed:', err);
      });
    });
    this.signOutDomBtnEl = signOutBtn;

    container.append(resetBtn, bossBtn, demoBtn, muteBtn, signOutBtn);
    document.body.appendChild(container);
    this.domOverlayEl = container;

    // Top-left Google Sign-In overlay card (only shown when JWT/Firebase absent & not in Demo Mode)
    const signInBox = document.createElement('div');
    signInBox.className = 'er-signin-overlay';
    signInBox.style.display = 'none';

    const title = document.createElement('div');
    title.className = 'er-signin-title';
    title.textContent = 'SIGN IN WITH GOOGLE';

    const sub = document.createElement('div');
    sub.className = 'er-signin-sub';
    sub.textContent = 'Sync profile, quests, and loot to Firebase.';

    const firebaseBtn = document.createElement('button');
    firebaseBtn.type = 'button';
    firebaseBtn.className = 'er-btn-gold';
    firebaseBtn.textContent = 'Google Cloud Sign-In';
    firebaseBtn.setAttribute('aria-label', 'Sign in with Google via Firebase');
    firebaseBtn.addEventListener('click', async () => {
      this.sound.unlock();
      if (this.domSignInStatusEl) this.domSignInStatusEl.textContent = 'Opening Google Sign-In...';
      try {
        await signInWithGooglePopup();
      } catch (err) {
        if (this.domSignInStatusEl) {
          this.domSignInStatusEl.textContent =
            err instanceof Error ? err.message : 'Firebase sign-in cancelled.';
        }
      }
    });

    const gisHost = document.createElement('div');
    gisHost.id = 'er-gis-btn-host';

    const status = document.createElement('div');
    status.className = 'er-signin-status';
    status.textContent = '';

    const demoQuick = document.createElement('button');
    demoQuick.type = 'button';
    demoQuick.className = 'er-btn-subtle';
    demoQuick.textContent = 'Preview in Demo Mode';
    demoQuick.addEventListener('click', () => {
      this.sound.unlock();
      this.toggleDemoMode(true);
    });

    signInBox.append(title, sub, firebaseBtn, gisHost, status, demoQuick);
    document.body.appendChild(signInBox);
    this.domSignInEl = signInBox;
    this.domGisBtnHost = gisHost;
    this.domSignInStatusEl = status;
  }

  private async syncFromFirebaseUser(user: User): Promise<void> {
    if (this.demoMode) return;
    try {
      const initialClaimed = this.readStreakClaimedToday() ? todayKey() : '';
      const cloud = await hydrateCloudStateForUser(user, this.player, initialClaimed);
      if (this.disposed) return;
      this.player = cloud.player;
      this.firebaseDisplayName = cloud.displayName;
      this.firebaseStreakClaimedDate = cloud.streakClaimedDate;
      this.bossDefeatedCount = cloud.bossDefeatedCount;
      if (cloud.streakClaimedDate === todayKey()) {
        this.markStreakClaimedToday();
      }
      if (cloud.quests.length > 0) {
        this.acceptedQuests = cloud.quests;
        this.refreshQuestLogUI();
        for (const rig of this.cardRigs) {
          const accepted = this.acceptedQuests.some((q) => q.id === rig.quest.id);
          if (accepted) this.markBoardCardAccepted(rig, true);
        }
      }
      if (cloud.inventory.length > 0) {
        this.ownedInventory = cloud.inventory;
      }
      this.applyPlayerToHUD(false);
      this.setSpeech(
        `Welcome back, ${cloud.displayName.split(' ')[0]}. Your ledger is synced.`,
        '#9b5cff'
      );
      this.syncBodyState();
    } catch (err) {
      console.error('[ErrantRealm] Firestore hydration failed:', err);
      this.setSpeech('Cloud ledger unreachable right now. Local progress kept.', '#e0635a');
    }
  }

  private getActiveFirebaseUid(): string | null {
    if (this.demoMode || !this.firebaseAuthReady || !this.firebaseUser) return null;
    return this.firebaseUser.uid;
  }

  // --- Auth & Live Production Backend Integration ---

  private async bootstrapBackendOrAuth(): Promise<void> {
    if (this.demoMode) {
      this.hideSignInCard();
      return;
    }

    this.setWakingRealm(true);
    // Warm up / check Fly backend health asynchronously
    this.api
      .checkHealth()
      .then((h) => {
        if (this.disposed) return;
        this.networkOffline = !h.ok;
        this.setWakingRealm(false);
        this.updateBoardRetryRunes(false);
      })
      .catch(() => {
        if (this.disposed) return;
        this.setWakingRealm(false);
        this.handleNetworkFailure();
      });

    const jwt = getStoredJwt();
    if (!jwt) {
      this.showSignInCard('Sign in with Google to sync your Realm.');
      return;
    }

    this.hideSignInCard();
    await this.loadAllLiveData();
  }

  private setWakingRealm(waking: boolean): void {
    this.isWakingRealm = waking;
    this.eventBannerActiveText = waking ? 'Waking the realm...' : this.eventBannerTitle;
    paintEventBannerCanvas(this.eventBannerSurface, this.eventBannerActiveText, '#e6b850');
    if (waking) {
      this.setSpeech(GARRICK_LINES.waking, '#f2c96b');
    }
  }

  private showSignInCard(statusLine: string): void {
    this.authRequired = true;
    this.authStatusText = statusLine;
    this.signInStatusText.text = statusLine;
    this.signInSpatialCard.visible = false; // Keep center unobstructed; crisp DOM card handles GIS
    if (this.domSignInEl) this.domSignInEl.style.display = 'flex';
    if (this.domSignInStatusEl) this.domSignInStatusEl.textContent = statusLine;
    this.initGoogleIdentityButton();
    this.syncBodyState();
  }

  private hideSignInCard(): void {
    this.authRequired = false;
    this.signInSpatialCard.visible = false;
    if (this.domSignInEl) this.domSignInEl.style.display = 'none';
    this.syncBodyState();
  }

  private initGoogleIdentityButton(): void {
    const win = window as unknown as { google?: { accounts?: GoogleIdentityAccounts } };
    if (!this.domGisBtnHost) return;
    if (!win.google?.accounts?.id) {
      window.setTimeout(() => {
        if (!this.disposed && this.authRequired) this.initGoogleIdentityButton();
      }, 600);
      return;
    }
    this.domGisBtnHost.innerHTML = '';
    win.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: async (res) => {
        if (!res.credential) return;
        if (this.domSignInStatusEl) this.domSignInStatusEl.textContent = 'Signing in...';
        try {
          await this.api.authenticateWithGoogle(res.credential);
          this.hideSignInCard();
          await this.loadAllLiveData();
        } catch (err) {
          this.showSignInCard(
            err instanceof Error ? err.message : 'Sign-in failed. Please retry.'
          );
        }
      },
    });
    win.google.accounts.id.renderButton(this.domGisBtnHost, {
      theme: 'filled_black',
      size: 'medium',
      text: 'signin_with',
      width: 240,
    });
  }

  private handleUnauthorized(): void {
    if (this.demoMode) return;
    setStoredJwt(null);
    this.setSpeech(GARRICK_LINES.authExpired, '#e0635a');
    this.showSignInCard(GARRICK_LINES.authExpired);
  }

  private handleNetworkFailure(): void {
    this.networkOffline = true;
    this.setSpeech(GARRICK_LINES.networkDown, '#e0635a');
    this.updateBoardRetryRunes(true);
    this.syncBodyState();
  }

  private updateBoardRetryRunes(showRetry: boolean): void {
    for (const rig of this.cardRigs) {
      const isAccepted = this.acceptedQuests.some(
        (q) => q.id === rig.quest.id && q.status === 'accepted'
      );
      const tex = drawQuestCardTexture(rig.quest, { accepted: isAccepted, retryRune: showRetry });
      tex.anisotropy = 4;
      rig.texture.dispose();
      rig.texture = tex;
      const frontMat = (rig.faceMesh.material as THREE.MeshStandardMaterial[])[4];
      frontMat.map = tex;
      frontMat.needsUpdate = true;
    }
  }

  private async loadAllLiveData(): Promise<void> {
    if (this.demoMode) return;
    this.setWakingRealm(true);
    this.networkOffline = false;

    const results = await Promise.allSettled([
      this.api.fetchProfile(this.player),
      this.api.fetchQuests(),
      this.api.fetchWorld(),
      this.api.fetchTavern(),
      this.api.fetchInventory(),
    ]);

    if (this.disposed) return;
    this.setWakingRealm(false);

    let anyAuthErr = false;
    let anyFail = false;

    // 1. Profile -> HUD
    if (results[0].status === 'fulfilled') {
      this.player = results[0].value;
      this.applyPlayerToHUD(false);
    } else if (results[0].reason instanceof ApiAuthError) {
      anyAuthErr = true;
    } else {
      anyFail = true;
    }

    // 2. Quests -> Board + Quest Log
    if (results[1].status === 'fulfilled') {
      let board = results[1].value.board;
      const active = results[1].value.active;
      if (board.length === 0) {
        try {
          const coords = await getBestEffortGeolocation();
          board = await this.api.generateQuests(coords);
        } catch {
          anyFail = true;
        }
      }
      if (board.length >= 3) {
        this.applyFreshBoardQuests(board.slice(0, 3));
      }
      if (active.length > 0) {
        this.acceptedQuests = active.map((q) => createAcceptedQuest(q));
        this.refreshQuestLogUI();
      }
    } else if (results[1].reason instanceof ApiAuthError) {
      anyAuthErr = true;
    } else {
      anyFail = true;
    }

    // 3. World event banner
    if (results[2].status === 'fulfilled') {
      this.eventBannerTitle = results[2].value.banner;
      this.eventBannerActiveText = this.eventBannerTitle;
      paintEventBannerCanvas(this.eventBannerSurface, this.eventBannerActiveText, '#e6b850');
    } else if (results[2].reason instanceof ApiAuthError) {
      anyAuthErr = true;
    }

    // 4. Garrick tavern dialogue
    if (results[3].status === 'fulfilled') {
      const tav = results[3].value;
      if (tav.rumors && tav.rumors.length > 0) this.customRumors = tav.rumors;
      if (tav.greeting) this.setSpeech(tav.greeting, '#9b5cff');
    } else if (results[3].reason instanceof ApiAuthError) {
      anyAuthErr = true;
    }

    // 5. Inventory owned loot
    if (results[4].status === 'fulfilled') {
      this.ownedInventory = results[4].value;
    } else if (results[4].reason instanceof ApiAuthError) {
      anyAuthErr = true;
    }

    if (anyAuthErr) {
      this.handleUnauthorized();
      return;
    }
    if (anyFail) {
      this.handleNetworkFailure();
    } else {
      this.updateBoardRetryRunes(false);
    }

    this.syncBodyState();
  }

  private applyPlayerToHUD(immediate = false): void {
    this.displayedLevel = this.player.level;
    this.streakBonus = evaluateDailyStreakBonus(
      this.player.streakDays,
      this.readStreakClaimedToday()
    );
    this.hudStreakOverride = undefined;
    if (immediate) {
      this.displayedXp = this.player.xp;
    }
    this.redrawHudCanvas();
  }

  public enableDemoMode(): void {
    if (!this.demoToggleBtn || this.demoMode) return;
    this.toggleDemoMode(true);
  }

  private toggleDemoMode(forceOn?: boolean): void {
    this.demoMode = forceOn !== undefined ? forceOn : !this.demoMode;
    this.demoToggleBtn.label = this.demoMode ? 'DEMO MODE: ON' : 'DEMO MODE: OFF';
    this.demoToggleBtn.style.backgroundColor = this.demoMode ? '#6b4710' : '#2a2018';
    this.demoToggleBtn.style.borderColor = this.demoMode ? '#f7d991' : '#7a5f32';
    if (this.demoDomBtnEl) {
      this.demoDomBtnEl.textContent = this.demoMode ? 'Demo Mode: On' : 'Demo Mode: Off';
      this.demoDomBtnEl.classList.toggle('is-active', this.demoMode);
    }

    if (this.demoMode) {
      this.hideSignInCard();
      this.networkOffline = false;
      this.setWakingRealm(false);
      this.eventBannerTitle = WORLD_EVENT.banner;
      this.eventBannerActiveText = this.eventBannerTitle;
      paintEventBannerCanvas(this.eventBannerSurface, this.eventBannerActiveText, '#e6b850');
      this.updateBoardRetryRunes(false);
      this.setSpeech(
        this.streakBonus.eligible ? GARRICK_LINES.streakBonus : GARRICK_LINES.greeting,
        '#d9a441'
      );
    } else {
      this.bootstrapBackendOrAuth();
    }
    this.syncBodyState();
  }

  // --- Weekly Boss: Golden Slime ---

  private spawnGoldenSlimeBoss(): void {
    // Dispose previous boss meshes if resetting
    for (const rig of this.bossRigs.values()) {
      this.bossRoot.remove(rig.group);
    }
    for (const hp of this.bossHpCards.values()) {
      this.bossRoot.remove(hp.surface.mesh);
      hp.surface.dispose();
    }
    if (this.bossLootMesh) {
      this.bossRoot.remove(this.bossLootMesh);
      this.bossLootMesh.geometry.dispose();
      this.bossLootMesh = null;
    }
    if (this.bossLootTex) {
      this.bossLootTex.dispose();
      this.bossLootTex = null;
    }
    this.bossRigs.clear();
    this.bossHpCards.clear();

    this.bossState = createInitialBossState();
    this.mountBossUnit(this.bossState.units[0], 0, 0);
  }

  private mountBossUnit(unit: BossUnitState, xOff: number, zOff: number): void {
    const rig = buildGoldenSlimeRig(unit.id, this.mats, unit.scale);
    rig.group.position.set(xOff, 0, zOff);
    this.bossRoot.add(rig.group);
    this.bossRigs.set(unit.id, rig);

    const isPrime = unit.id === 'prime';
    const title = isPrime ? 'GOLDEN SLIME · WEEKLY BOSS' : 'MINI GOLDEN SLIME';
    const surface = createCanvasPanelSurface(
      isPrime ? 540 : 400,
      144,
      isPrime ? 0.56 : 0.40,
      isPrime ? 0.15 : 0.11,
      4
    );
    paintBossHpCanvas(surface, title, unit.hp, unit.maxHp);
    surface.mesh.position.set(xOff + 0.14, isPrime ? 0.56 : 0.42, zOff + 0.30);
    surface.mesh.xb = { pointerEvents: 'none' };
    this.bossRoot.add(surface.mesh);
    this.bossHpCards.set(unit.id, { surface, title, hp: unit.hp, maxHp: unit.maxHp });
  }

  private throwOrbAtBoss(targetUnitId?: BossUnitState['id']): void {
    if (this.bossState.phase === 'defeated') {
      // Respawn fresh weekly boss on re-click so players can replay
      this.spawnGoldenSlimeBoss();
      this.setSpeech(GARRICK_LINES.bossSpawn, '#f2c96b');
      return;
    }

    const alive = this.bossState.units.find(
      (u) => u.alive && (!targetUnitId || u.id === targetUnitId)
    );
    if (!alive) return;
    const rig = this.bossRigs.get(alive.id);
    if (!rig) return;

    this.sound.playOrbThrow();

    const start = new THREE.Vector3();
    if (xb.core.camera) {
      xb.core.camera.getWorldPosition(start);
      start.y -= 0.2;
      _tmpRayDir.set(0, 0, -1).applyQuaternion(xb.core.camera.quaternion);
      start.addScaledVector(_tmpRayDir, 0.35);
    } else {
      start.set(0, 1.35, -0.35);
    }
    this.bossRoot.worldToLocal(start);

    const end = rig.group.position.clone().add(new THREE.Vector3(0, 0.22 * alive.scale, 0));
    const control = start.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.55, 0));

    const mesh = new THREE.Mesh(
      this.orbGeo,
      Math.random() > 0.5 ? this.purpleBurstMat : this.goldBurstMat
    );
    mesh.scale.setScalar(1.5);
    mesh.position.copy(start);
    this.bossRoot.add(mesh);

    this.bossOrbs.push({
      mesh,
      start,
      control,
      end,
      t: 0,
      duration: 0.42,
      targetId: alive.id,
    });
  }

  private resolveBossOrbHit(targetId: BossUnitState['id']): void {
    // Auto-retarget to any surviving unit so rapid-fire orbs never waste damage on defeated slimes
    let resolvedId = targetId;
    const requested = this.bossState.units.find((u) => u.id === targetId && u.alive);
    if (!requested) {
      const fallbackAlive = this.bossState.units.find((u) => u.alive);
      if (!fallbackAlive) return;
      resolvedId = fallbackAlive.id;
    }

    const res = applyBossHit(this.bossState, resolvedId, 25);
    this.bossState = res.nextState;

    const rig = this.bossRigs.get(resolvedId);
    if (rig) {
      rig.flashTimer = 0.22;
      const worldBurst = rig.group.position.clone().add(this.bossRoot.position);
      this.tavernRoot.worldToLocal(worldBurst);
      this.spawnBurst(worldBurst.add(new THREE.Vector3(0, 0.25, 0)), 14, 'gold');
    }

    if (res.didSplit) {
      this.sound.playSlimeHit(true);
      // Remove prime slime & spawn TWO smaller golden slimes hopping side-by-side!
      const primeRig = this.bossRigs.get('prime');
      const primeHp = this.bossHpCards.get('prime');
      if (primeRig) this.bossRoot.remove(primeRig.group);
      if (primeHp) {
        this.bossRoot.remove(primeHp.surface.mesh);
        primeHp.surface.dispose();
      }
      this.bossRigs.delete('prime');
      this.bossHpCards.delete('prime');

      this.mountBossUnit(this.bossState.units[0], -0.28, 0.06);
      this.mountBossUnit(this.bossState.units[1], 0.28, -0.05);
      this.setSpeech(GARRICK_LINES.bossSplit, '#f2c96b');
      this.syncBodyState();
      return;
    }

    this.sound.playSlimeHit(false);

    // Update HP bars for surviving units
    for (const u of this.bossState.units) {
      const ui = this.bossHpCards.get(u.id);
      const uRig = this.bossRigs.get(u.id);
      if (!u.alive) {
        if (uRig) uRig.group.visible = false;
        if (ui) ui.surface.mesh.visible = false;
      } else if (ui) {
        ui.hp = u.hp;
        ui.maxHp = u.maxHp;
        paintBossHpCanvas(ui.surface, ui.title, u.hp, u.maxHp);
      }
    }

    if (res.didDefeat) {
      this.sound.playLevelUp();
      this.sound.playCoinShimmer();
      this.setSpeech(GARRICK_LINES.bossDefeated, '#ffda78');
      this.triggerGarrickAnim('applaud', 2.8);

      // Drop a Legendary Loot Card rising off the floor!
      const drop = res.nextState.dropLoot ?? LEGENDARY_BOSS_LOOT;
      this.bossLootTex = drawLootCardTexture(drop);
      const lootGeo = new THREE.BoxGeometry(0.46, 0.32, 0.01);
      const lootBack = new THREE.MeshStandardMaterial({ color: 0x1e1610, roughness: 0.7 });
      const lootFront = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.bossLootTex,
        roughness: 0.65,
        emissive: 0x5c3b06,
        emissiveIntensity: 0.14,
      });
      this.bossLootMesh = new THREE.Mesh(lootGeo, [
        lootBack,
        lootBack,
        lootBack,
        lootBack,
        lootFront,
        lootBack,
      ]);
      this.bossLootMesh.position.set(0, 0.28, 0);
      this.bossRoot.add(this.bossLootMesh);

      if (!this.ownedInventory.some((i) => i.id === drop.id)) {
        this.ownedInventory.push(drop);
      }
      this.bossDefeatedCount += 1;
      const uid = this.getActiveFirebaseUid();
      if (uid) {
        void saveLootItemInCloud(uid, drop, 'boss').catch(() => {});
        void saveUserProgress(
          uid,
          this.firebaseDisplayName,
          this.player,
          this.firebaseStreakClaimedDate,
          this.bossDefeatedCount
        ).catch(() => {});
      }
    }

    this.syncBodyState();
  }

  // --- Inventory Floating Row ---

  private toggleInventoryRow(): void {
    this.sound.unlock();
    this.sound.playParchmentRustle();
    this.inventoryVisible = !this.inventoryVisible;
    if (!this.inventoryVisible) {
      this.inventoryRowGroup.visible = false;
      return;
    }

    // Clear old meshes & textures
    while (this.inventoryRowGroup.children.length > 0) {
      const child = this.inventoryRowGroup.children[0] as THREE.Mesh;
      this.inventoryRowGroup.remove(child);
      child.geometry?.dispose?.();
    }
    this.inventoryTextures.forEach((t) => t.dispose());
    this.inventoryTextures = [];

    const items: LootItem[] =
      this.ownedInventory.length > 0
        ? this.ownedInventory
        : [
            {
              id: 'empty-pouch',
              name: 'Satchel Empty',
              rarity: 'Common',
              stat: 'strength',
              bonus: 0,
              flavor: 'Complete a quest or slay the Golden Slime.',
              color: '#d6ccb8',
              glowColor: '#8c806d',
            },
          ];

    const shown = items.slice(0, 4);
    const spacing = 0.34;
    const startX = -((shown.length - 1) * spacing) / 2;
    shown.forEach((item, idx) => {
      const tex = drawLootCardTexture(item);
      tex.anisotropy = 4;
      this.inventoryTextures.push(tex);
      const card = new THREE.Mesh(
        new THREE.BoxGeometry(0.30, 0.21, 0.008),
        new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, roughness: 0.72 })
      );
      card.position.set(startX + idx * spacing, 0, 0);
      this.inventoryRowGroup.add(card);
    });
    this.inventoryRowGroup.visible = true;
  }

  // --- Helpers & Core Actions ---

  private setSpeech(line: string, borderHex = '#9b5cff'): void {
    this.speechText = line;
    this.speechAccentHex = borderHex;
    if (this.speechSurface) {
      paintSpeechBubbleCanvas(this.speechSurface, line, borderHex);
    }
  }

  private syncBodyState(): void {
    document.body.dataset.phase = this.phase;
    document.body.dataset.mode = this.demoMode ? 'demo' : 'live';
    document.body.dataset.auth = this.authRequired ? 'required' : 'ready';
    document.body.dataset.level = String(this.player.level);
    document.body.dataset.xp = String(this.player.xp);
    document.body.dataset.accepted = String(this.acceptedQuests.length);
    document.body.dataset.bossPhase = this.bossState.phase;
    document.body.dataset.streakReady = String(this.streakBonus.eligible);
    document.body.dataset.loot = this.pendingLoot?.name ?? '';
  }

  private exposeTestHook(): void {
    (window as unknown as { __ERRANT_REALM__?: unknown }).__ERRANT_REALM__ = {
      setDemoMode: (on: boolean) => this.toggleDemoMode(on),
      acceptQuestIndex: (idx: number) => {
        const rig = this.cardRigs[idx];
        if (rig) this.acceptQuestCard(rig);
      },
      openFirstAccepted: () => {
        const active = this.acceptedQuests.find((q) => q.status === 'accepted');
        if (active) this.openMissionReport(active.id);
      },
      submitProof: () => this.submitSelectedProof(),
      openChest: () => this.openTreasureChest(),
      throwOrbAtBoss: () => this.throwOrbAtBoss(),
      toggleInventory: () => this.toggleInventoryRow(),
      talkToGarrick: () => this.tellGarrickRumor(),
      newQuests: () => this.handleNewQuestsAction(),
      resetView: () => this.resetView(),
      getState: () => ({
        phase: this.phase,
        demoMode: this.demoMode,
        level: this.player.level,
        xp: this.player.xp,
        streakBonus: this.streakBonus,
        attributes: this.player.attributes,
        bossPhase: this.bossState.phase,
        bossUnits: this.bossState.units,
        accepted: this.acceptedQuests.map((q) => ({ id: q.id, title: q.title, status: q.status })),
        boardQuests: this.cardRigs.map((r) => r.quest.title),
        speech: this.speechText,
        loot: this.pendingLoot,
      }),
    };
  }

  // --- XR Blocks Interaction Hooks ---

  override onHoverEnter(event: xb.HoverEvent): void {
    const surface = event.surface;
    if (!surface) return;
    const kind = surface.userData?.kind;
    if (kind === 'quest-card' || kind === 'garrick' || kind === 'chest' || kind === 'boss') {
      this.hoveredObject = surface;
      this.sound.playHover();
    }
  }

  override onHoverExit(event: xb.HoverEvent): void {
    if (this.hoveredObject && event.surface === this.hoveredObject) {
      this.hoveredObject = null;
    }
  }

  override onObjectSelectStart(event: xb.SelectEvent): void {
    this.sound.unlock();
    const surface = event.surface;
    if (!surface) return;

    if (surface === this.boardDragHandle) {
      event.stopGlobalPropagation();
      event.stopPropagation();
      this.isDraggingBoard = true;
      this.activeDragController = event.source?.controller ?? null;
      this.dragPlaneY = this.tavernRoot.position.y + 0.54;
      if (event.intersection) {
        this.dragOffset.subVectors(this.tavernRoot.position, event.intersection.point);
      } else {
        this.dragOffset.set(0, 0, 0);
      }
      return;
    }

    const kind = surface.userData?.kind;
    if (kind === 'quest-card') {
      event.stopGlobalPropagation();
      event.stopPropagation();
      const rig = this.cardRigs[surface.userData.slotIndex];
      if (rig) this.acceptQuestCard(rig);
    } else if (kind === 'garrick') {
      event.stopGlobalPropagation();
      event.stopPropagation();
      this.tellGarrickRumor();
    } else if (kind === 'chest') {
      event.stopGlobalPropagation();
      event.stopPropagation();
      this.openTreasureChest();
    } else if (kind === 'boss') {
      event.stopGlobalPropagation();
      event.stopPropagation();
      this.throwOrbAtBoss(surface.userData.unitId);
    }
  }

  override onObjectSelectEnd(): void {
    if (this.isDraggingBoard) {
      this.isDraggingBoard = false;
      this.activeDragController = null;
    }
  }

  public triggerPrimaryAction(): void {
    this.sound.unlock();
    this.throwOrbAtBoss();
  }

  /**
   * Raycasts from NDC coordinates (e.g. touch tap or center crosshair 0,0) and
   * triggers the exact same action as XR pinch on quest cards, Garrick, chest,
   * or Golden Slime boss, with a brief scale highlight for tap confirmation.
   */
  public interactAtNDC(ndcX: number, ndcY: number): boolean {
    const camera = xb.core.camera;
    if (!camera) return false;

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

    const targets: THREE.Object3D[] = [this.tavernRoot, this.bossRoot];
    const hits = raycaster.intersectObjects(targets, true);

    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object;
      while (cur) {
        const kind = cur.userData?.kind;
        if (
          kind === 'quest-card' ||
          kind === 'garrick' ||
          kind === 'chest' ||
          kind === 'boss'
        ) {
          this.sound.unlock();
          const highlightTarget =
            cur.parent && cur.parent !== this.tavernRoot && cur.parent !== this.bossRoot
              ? cur.parent
              : cur;
          this.pulseTouchHighlight(highlightTarget);

          if (kind === 'quest-card') {
            const rig = this.cardRigs[cur.userData.slotIndex];
            if (rig) {
              this.acceptQuestCard(rig);
              return true;
            }
          } else if (kind === 'garrick') {
            this.tellGarrickRumor();
            return true;
          } else if (kind === 'chest') {
            this.openTreasureChest();
            return true;
          } else if (kind === 'boss') {
            this.throwOrbAtBoss(cur.userData.unitId);
            return true;
          }
        }
        cur = cur.parent;
      }
    }
    return false;
  }

  private pulseTouchHighlight(obj: THREE.Object3D): void {
    const baseScale = obj.scale.clone();
    obj.scale.multiplyScalar(1.09);
    window.setTimeout(() => {
      if (!this.disposed) {
        obj.scale.copy(baseScale);
      }
    }, 180);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const key = e.key.toLowerCase();
    if (key === '1' && this.cardRigs[0]) {
      this.sound.unlock();
      this.acceptQuestCard(this.cardRigs[0]);
    } else if (key === '2' && this.cardRigs[1]) {
      this.sound.unlock();
      this.acceptQuestCard(this.cardRigs[1]);
    } else if (key === '3' && this.cardRigs[2]) {
      this.sound.unlock();
      this.acceptQuestCard(this.cardRigs[2]);
    } else if (key === 'n') {
      this.sound.unlock();
      this.handleNewQuestsAction();
    } else if (key === 'g') {
      this.sound.unlock();
      this.tellGarrickRumor();
    } else if (key === 'b') {
      this.sound.unlock();
      this.throwOrbAtBoss();
    } else if (key === 'i') {
      this.toggleInventoryRow();
    } else if (key === 'r') {
      this.sound.unlock();
      this.resetView();
    } else if (key === 'm') {
      const next = !this.sound.isMuted();
      this.sound.setMuted(next);
      if (this.muteBtnEl) this.muteBtnEl.textContent = next ? 'Audio Off' : 'Audio On';
    } else if (key === 'enter' && this.phase === 'report') {
      this.submitSelectedProof();
    } else if (key === 'o' && this.phase === 'chest_ready') {
      this.openTreasureChest();
    }
  }

  // --- Quest Acceptance (Server-Confirmed in Live Mode, Instant in Demo Mode) ---

  private async acceptQuestCard(rig: QuestCardRig): Promise<void> {
    if (this.shuffleAnims.length > 0) return;

    // If offline, clicking a card with retry rune retries loading live data
    if (!this.demoMode && this.networkOffline) {
      await this.loadAllLiveData();
      return;
    }

    if (!canAcceptQuest(rig.quest.id, this.acceptedQuests)) {
      this.setSpeech('That contract already wears your wax seal, Ranger.', '#c9973b');
      this.triggerGarrickAnim('nod', 0.9);
      return;
    }

    this.sound.playParchmentRustle();

    // Launch flying card toward Quest Log
    const flyTex = drawQuestCardTexture(rig.quest, { accepted: true });
    const flyMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.22, 0.29),
      new THREE.MeshBasicMaterial({ map: flyTex, side: THREE.DoubleSide })
    );
    const startLocal = rig.group.position.clone().add(this.boardGroup.position);
    const endLocal = QUEST_LOG_LOCAL_POS.clone().add(new THREE.Vector3(0, 0, 0.04));
    const control = startLocal.clone().lerp(endLocal, 0.5).add(new THREE.Vector3(0, 0.24, 0.28));
    flyMesh.position.copy(startLocal);
    this.tavernRoot.add(flyMesh);

    if (this.demoMode) {
      this.markBoardCardAccepted(rig, true);
      this.flyingCards.push({
        mesh: flyMesh,
        start: startLocal,
        control,
        end: endLocal,
        t: 0,
        duration: 0.55,
        texture: flyTex,
        quest: rig.quest,
      });
      this.setSpeech(GARRICK_LINES.accepted, '#d9a441');
      this.triggerGarrickAnim('nod', 1.35);
      return;
    }

    // Live Production Mode: only stamp ACCEPTED after API confirms!
    try {
      const acceptRes = await this.api.acceptQuest(rig.quest.id);
      if (acceptRes.ok) {
        this.markBoardCardAccepted(rig, true);
        this.flyingCards.push({
          mesh: flyMesh,
          start: startLocal,
          control,
          end: endLocal,
          t: 0,
          duration: 0.55,
          texture: flyTex,
          quest: rig.quest,
        });
        this.setSpeech(GARRICK_LINES.accepted, '#d9a441');
        this.triggerGarrickAnim('nod', 1.35);
      } else {
        // Server rejected -> card flies BACK to the board & Garrick shakes his head!
        this.flyingCards.push({
          mesh: flyMesh,
          start: endLocal,
          control,
          end: startLocal,
          t: 0,
          duration: 0.5,
          texture: flyTex,
          quest: rig.quest,
          reverse: true,
          slotIndex: rig.slotIndex,
        });
        this.setSpeech(GARRICK_LINES.rejected, '#e0635a');
        this.triggerGarrickAnim('shake', 1.2);
      }
    } catch (err) {
      this.tavernRoot.remove(flyMesh);
      flyMesh.geometry.dispose();
      (flyMesh.material as THREE.Material).dispose();
      flyTex.dispose();
      if (err instanceof ApiAuthError) return;
      this.handleNetworkFailure();
    }
  }

  private markBoardCardAccepted(rig: QuestCardRig, accepted: boolean): void {
    const stampedTex = drawQuestCardTexture(rig.quest, { accepted });
    const frontMat = (rig.faceMesh.material as THREE.MeshStandardMaterial[])[4];
    rig.texture.dispose();
    rig.texture = stampedTex;
    frontMat.map = stampedTex;
    frontMat.needsUpdate = true;
    rig.waxMesh.visible = accepted;
  }

  private finalizeQuestAcceptance(quest: QuestDefinition): void {
    if (!canAcceptQuest(quest.id, this.acceptedQuests)) return;
    this.acceptedQuests.push(createAcceptedQuest(quest));
    this.refreshQuestLogUI();
    this.sound.playWaxStamp();
    this.spawnBurst(QUEST_LOG_LOCAL_POS, 12, 'ember');
    const uid = this.getActiveFirebaseUid();
    if (uid) {
      void saveAcceptedQuest(uid, quest).catch(() => {});
    }
    this.syncBodyState();
  }

  private openMissionReport(questId: string): void {
    const q = this.acceptedQuests.find((item) => item.id === questId && item.status !== 'completed');
    if (!q) return;

    this.sound.playParchmentRustle();
    this.selectedQuestId = q.id;
    this.phase = 'report';

    this.reportTitleText.text = q.title;
    this.reportTaskText.text = q.task;
    this.reportPromptText.text = `Proof: ${q.proofPrompt}  (+${q.xp} XP)`;
    this.reportSubmitBtn.visible = true;
    this.reportSubmitBtn.disabled = false;
    this.reportDeepLinkPanel.visible = false;
    this.reportCopyBtn.label = 'COPY DEEP LINK';
    this.verdictPanel.visible = false;
    this.verdictStampBadge.visible = false;
    this.reportCard.visible = true;

    this.syncBodyState();
  }

  private submitSelectedProof(): void {
    if (!this.selectedQuestId || this.phase !== 'report') return;
    const q = this.acceptedQuests.find((item) => item.id === this.selectedQuestId);
    if (!q) return;

    // Production Mode: explain proof is captured on the mobile app with copyable deep link
    if (!this.demoMode) {
      this.reportSubmitBtn.visible = false;
      this.reportDeepLinkPanel.visible = true;
      this.sound.playParchmentRustle();
      this.setSpeech('Snap your proof on the phone app to claim your reward.', '#d9a441');
      this.syncBodyState();
      return;
    }

    // Demo Mode: simulated AI Dungeon Master verdict & chest reveal (never writes to API!)
    q.status = 'judging';
    this.phase = 'verdict';
    this.currentVerdict = simulateProofVerdict(q);
    this.verdictDisplayPct = 0;
    this.verdictTimer = 0;
    this.verdictStamped = false;
    this.lastTickPct = -1;

    this.reportSubmitBtn.visible = false;
    this.verdictPanel.visible = true;
    this.verdictStampBadge.visible = false;
    this.verdictScoreText.text = 'CONFIDENCE  0%';
    this.verdictBar.value = 0;
    this.verdictSummaryText.text = 'AI Dungeon Master examining proof...';

    this.sound.playMagicMaterialize();
    this.setSpeech(GARRICK_LINES.judging, '#9b5cff');
    this.syncBodyState();
  }

  private copyProofDeepLink(): void {
    if (!this.selectedQuestId) return;
    const deepLink = `errantrealm://quest/${encodeURIComponent(this.selectedQuestId)}/proof`;
    navigator.clipboard
      ?.writeText(deepLink)
      .then(() => {
        this.reportCopyBtn.label = 'LINK COPIED';
      })
      .catch(() => {
        this.reportCopyBtn.label = deepLink;
      });
    this.sound.playCoinShimmer();
  }

  private completeVerdictStamp(): void {
    if (!this.currentVerdict || this.verdictStamped) return;
    this.verdictStamped = true;

    this.verdictStampBadge.visible = true;
    this.verdictSummaryText.text = `${this.currentVerdict.summary}  Double loot active.`;
    this.sound.playWaxStamp();
    this.sound.playMagicMaterialize();

    const q = this.acceptedQuests.find((item) => item.id === this.currentVerdict!.questId);
    if (q) q.status = 'completed';
    this.refreshQuestLogUI();

    this.pendingLoot = rollLootItem(q?.attribute, this.player.completedCount);
    this.chest.setLootItem(this.pendingLoot);

    this.setSpeech(GARRICK_LINES.applaud, '#f2c96b');
    this.triggerGarrickAnim('applaud', 2.4);

    this.chest.group.visible = true;
    this.chest.lidPivot.rotation.x = 0;
    this.chest.lootCardMesh.visible = false;
    this.chest.innerGlowLight.intensity = 0;
    this.chestMaterializeProgress = 0;
    this.chestOpenProgress = 0;
    this.chestTargetOpen = false;
    this.chestHintCard.visible = true;
    this.phase = 'chest_ready';

    this.spawnBurst(new THREE.Vector3(-0.02, 0.14, 0.28), 24, 'purple');
    this.syncBodyState();
  }

  private openTreasureChest(): void {
    if (this.phase !== 'chest_ready' || this.chestTargetOpen) return;

    this.reportCard.visible = false;
    this.chestHintCard.visible = false;
    this.chestTargetOpen = true;
    this.lootRevealTimer = 0;
    this.phase = 'chest_opened';

    this.sound.playChestCreak();
    setTimeout(() => {
      if (!this.disposed) this.sound.playCoinShimmer();
    }, 240);

    this.spawnBurst(new THREE.Vector3(-0.02, 0.18, 0.28), 40, 'gold');

    const quest = this.acceptedQuests.find((item) => item.id === this.selectedQuestId);
    const baseXp = quest?.xp ?? 120;
    const loot = this.pendingLoot ?? rollLootItem(undefined, 0);
    if (!this.ownedInventory.some((i) => i.id === loot.id)) {
      this.ownedInventory.push(loot);
    }

    // Apply daily streak ember-glow bonus multiplier on day's first completed quest!
    const streakMult = this.streakBonus.eligible ? this.streakBonus.multiplier : 1;
    const result = applyQuestCompletion(this.player, baseXp, loot, streakMult);
    this.player = result.nextPlayer;

    if (this.streakBonus.eligible && result.streakBonusXp > 0) {
      this.markStreakClaimedToday();
      this.firebaseStreakClaimedDate = todayKey();
      this.streakBonus = evaluateDailyStreakBonus(this.player.streakDays, true);
      this.hudStreakOverride = `EMBER BONUS +${result.streakBonusXp} XP!`;
      setTimeout(() => {
        if (!this.disposed) this.sound.playStreakBonusChime();
      }, 420);
    }

    const uid = this.getActiveFirebaseUid();
    if (uid) {
      if (quest) void markQuestCompletedInCloud(uid, quest.id).catch(() => {});
      void saveLootItemInCloud(uid, loot, 'chest').catch(() => {});
      void saveUserProgress(
        uid,
        this.firebaseDisplayName,
        this.player,
        this.firebaseStreakClaimedDate,
        this.bossDefeatedCount
      ).catch(() => {});
    }

    this.redrawHudCanvas();

    // Launch glowing XP orbs from chest to HUD bar
    const orbCount = 8;
    for (let i = 0; i < orbCount; i++) {
      const orbMesh = new THREE.Mesh(
        this.orbGeo,
        i % 2 === 0 ? this.goldBurstMat : this.purpleBurstMat
      );
      const start = new THREE.Vector3(
        -0.02 + (Math.random() - 0.5) * 0.12,
        0.2,
        0.28 + (Math.random() - 0.5) * 0.08
      );
      const end = HUD_WORLD_LOCAL_TARGET.clone().add(new THREE.Vector3(0.06, -0.02, 0.04));
      const control = start
        .clone()
        .lerp(end, 0.45)
        .add(new THREE.Vector3((Math.random() - 0.5) * 0.25, 0.28 + Math.random() * 0.15, 0.15));
      orbMesh.position.copy(start);
      this.tavernRoot.add(orbMesh);
      this.xpOrbs.push({ mesh: orbMesh, start, control, end, t: -i * 0.075, duration: 0.78 });
    }

    if (result.leveledUp) {
      setTimeout(() => {
        if (!this.disposed) this.triggerLevelUp();
      }, 950);
    }

    this.setSpeech(
      result.streakBonusXp > 0
        ? `${loot.name}! Ember streak added +${result.streakBonusXp} XP.`
        : `${loot.name}! ${loot.flavor}`,
      loot.color
    );
    this.syncBodyState();
  }

  private triggerLevelUp(): void {
    this.phase = 'level_up';
    this.levelUpTimer = 3.2;
    this.displayedLevel = this.player.level;
    this.hudLevelUpVisible = true;
    this.redrawHudCanvas();
    this.sound.playLevelUp();
    this.setSpeech(GARRICK_LINES.levelUp, '#f2c96b');
    this.triggerGarrickAnim('applaud', 2.8);

    if (this.levelUpPillar) {
      this.levelUpPillar.visible = true;
      (this.levelUpPillar.material as THREE.MeshBasicMaterial).opacity = 0.48;
    }
    if (this.levelUpLight) this.levelUpLight.intensity = 4.6;
    this.spawnBurst(new THREE.Vector3(-0.02, 0.35, 0.2), 52, 'gold');
    this.syncBodyState();
  }

  private tellGarrickRumor(): void {
    const pool = this.customRumors.length > 0 ? this.customRumors : GARRICK_LINES.rumors;
    this.rumorIndex = nextRumorIndex(this.rumorIndex, pool.length);
    const line = pool[this.rumorIndex];
    this.setSpeech(line, '#9b5cff');
    this.triggerGarrickAnim('speak', 1.6);
    this.sound.playRumor();
    this.syncBodyState();
  }

  private async handleNewQuestsAction(): Promise<void> {
    if (this.shuffleAnims.length > 0) return;

    if (this.demoMode) {
      const currentIds = new Set(this.cardRigs.map((r) => r.quest.id));
      const fresh = dealFreshQuests(QUEST_POOL, currentIds, 3);
      this.applyFreshBoardQuests(fresh);
      return;
    }

    this.setWakingRealm(true);
    try {
      const coords = await getBestEffortGeolocation();
      const fresh = await this.api.generateQuests(coords);
      this.setWakingRealm(false);
      if (fresh.length >= 3) {
        this.applyFreshBoardQuests(fresh.slice(0, 3));
      } else {
        const currentIds = new Set(this.cardRigs.map((r) => r.quest.id));
        this.applyFreshBoardQuests(dealFreshQuests(QUEST_POOL, currentIds, 3));
      }
      this.updateBoardRetryRunes(false);
    } catch (err) {
      this.setWakingRealm(false);
      if (err instanceof ApiAuthError) return;
      this.handleNetworkFailure();
    }
  }

  private applyFreshBoardQuests(fresh: QuestDefinition[]): void {
    this.sound.playShuffle();
    this.shuffleAnims = this.cardRigs.map((rig, i) => ({
      rig,
      t: 0,
      delay: i * 0.08,
      nextQuest: fresh[i] ?? QUEST_POOL[i],
      swapped: false,
    }));
    this.setSpeech(GARRICK_LINES.shuffled, '#c9973b');
    this.triggerGarrickAnim('nod', 1.0);
    this.syncBodyState();
  }

  private resetView(): void {
    this.targetRootPos.copy(this.initialAnchorPos);
    this.tavernRoot.rotation.set(0, 0, 0);
    this.sound.playParchmentRustle();
    this.setSpeech(GARRICK_LINES.greeting, '#c9973b');
  }

  private triggerGarrickAnim(
    mood: 'nod' | 'shake' | 'applaud' | 'speak',
    duration: number
  ): void {
    this.garrickMood = mood;
    this.garrickAnimTimer = duration;
  }

  private spawnBurst(origin: THREE.Vector3, count: number, palette: 'gold' | 'ember' | 'purple'): void {
    for (let i = 0; i < count; i++) {
      const mat =
        palette === 'gold'
          ? i % 3 === 0
            ? this.emberBurstMat
            : this.goldBurstMat
          : palette === 'purple'
            ? i % 2 === 0
              ? this.purpleBurstMat
              : this.goldBurstMat
            : this.emberBurstMat;
      const geo = palette === 'gold' && i % 2 === 0 ? this.coinGeo : this.sparkGeo;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(origin);
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.4 + Math.random() * 1.15;
      const vel = new THREE.Vector3(
        Math.cos(angle) * speed * 0.55,
        0.85 + Math.random() * 1.35,
        Math.sin(angle) * speed * 0.55
      );
      this.tavernRoot.add(mesh);
      this.burstParticles.push({
        mesh,
        vel,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.7,
        rotSpeed: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        ),
      });
    }
  }

  // --- Per-Frame Update Loop ---

  override update(): void {
    if (this.disposed) return;
    const dt = Math.min(xb.getDeltaTime?.() ?? 0.016, 0.05);
    this.elapsed += dt;

    // 1. Active board drag repositioning
    if (this.isDraggingBoard && this.activeDragController) {
      this.activeDragController.getWorldPosition(_tmpRayOrigin);
      this.activeDragController.getWorldQuaternion(_tmpQuat);
      _tmpRayDir.set(0, 0, -1).applyQuaternion(_tmpQuat);
      _tmpPlane.setFromNormalAndCoplanarPoint(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, this.dragPlaneY, 0)
      );
      const ray = new THREE.Ray(_tmpRayOrigin, _tmpRayDir);
      if (ray.intersectPlane(_tmpPlane, _tmpDragHit)) {
        this.targetRootPos.x = THREE.MathUtils.clamp(_tmpDragHit.x + this.dragOffset.x, -1.6, 1.6);
        this.targetRootPos.z = THREE.MathUtils.clamp(_tmpDragHit.z + this.dragOffset.z, -2.4, -0.65);
      }
    }
    this.tavernRoot.position.lerp(this.targetRootPos, 1 - Math.exp(-9 * dt));

    // 2. Warm tavern lantern (pulses brighter while "Waking the realm...")
    const wakePulse = this.isWakingRealm ? 0.8 + 0.5 * Math.sin(this.elapsed * 5.2) : 1.0;
    const flicker =
      (0.94 + Math.sin(this.elapsed * 9.5) * 0.04 + Math.sin(this.elapsed * 21.3) * 0.02) *
      wakePulse;
    this.lantern.pointLight.intensity = 1.05 * flicker;
    this.lantern.flameMesh.scale.setScalar(0.95 + (flicker - 0.9) * 1.4);

    // 3. Ambient particles
    this.ambientParticles.update(dt, this.elapsed);

    // 4. World-event banner gentle gold pulse (throttled ~8Hz for silky perf)
    if (this.elapsed - this.lastBannerDrawTime > 0.14) {
      this.lastBannerDrawTime = this.elapsed;
      const bannerPulse = 0.5 + 0.5 * Math.sin(this.elapsed * 2.8);
      _tmpColor.set('#c9973b').lerp(new THREE.Color('#ffde82'), bannerPulse);
      paintEventBannerCanvas(
        this.eventBannerSurface,
        this.eventBannerActiveText,
        `#${_tmpColor.getHexString()}`
      );
    }

    // 5. Quest cards hover glow & scale
    for (const rig of this.cardRigs) {
      const isHovered = this.hoveredObject === rig.hitMesh;
      const targetScale = isHovered ? 1.075 : 1.0;
      const targetZ = isHovered ? rig.baseLocalPos.z + 0.028 : rig.baseLocalPos.z;
      const s = THREE.MathUtils.lerp(rig.group.scale.x, targetScale, 1 - Math.exp(-12 * dt));
      rig.group.scale.setScalar(s);
      rig.group.position.z = THREE.MathUtils.lerp(rig.group.position.z, targetZ, 1 - Math.exp(-12 * dt));
      const glowMat = rig.glowMesh.material as THREE.MeshBasicMaterial;
      glowMat.opacity = THREE.MathUtils.lerp(
        glowMat.opacity,
        isHovered ? 0.42 : 0.0,
        1 - Math.exp(-10 * dt)
      );
    }

    // 6. Card shuffle animations
    for (let i = this.shuffleAnims.length - 1; i >= 0; i--) {
      const anim = this.shuffleAnims[i];
      anim.t += dt;
      if (anim.t < anim.delay) continue;
      const localT = (anim.t - anim.delay) / 0.48;
      if (localT < 0.5) {
        const k = localT / 0.5;
        anim.rig.group.rotation.y = k * (Math.PI / 2);
        anim.rig.group.position.y = anim.rig.baseLocalPos.y + Math.sin(k * Math.PI) * 0.05;
      } else if (localT < 1) {
        if (!anim.swapped) {
          anim.swapped = true;
          anim.rig.quest = anim.nextQuest;
          anim.rig.texture.dispose();
          const newTex = drawQuestCardTexture(anim.nextQuest);
          newTex.anisotropy = 4;
          anim.rig.texture = newTex;
          const frontMat = (anim.rig.faceMesh.material as THREE.MeshStandardMaterial[])[4];
          frontMat.map = newTex;
          frontMat.needsUpdate = true;
          anim.rig.waxMesh.visible = false;
          anim.rig.group.name = `Quest Card: ${anim.nextQuest.title}`;
          anim.rig.hitMesh.name = `Hit Quest ${anim.nextQuest.title}`;
        }
        const k = (localT - 0.5) / 0.5;
        anim.rig.group.rotation.y = (1 - k) * (-Math.PI / 2);
        anim.rig.group.position.y = anim.rig.baseLocalPos.y;
      } else {
        anim.rig.group.rotation.y = 0;
        anim.rig.group.position.y = anim.rig.baseLocalPos.y;
        this.shuffleAnims.splice(i, 1);
      }
    }

    // 7. Flying cards (forward accept & reverse reject bounce!)
    for (let i = this.flyingCards.length - 1; i >= 0; i--) {
      const f = this.flyingCards[i];
      f.t += dt / f.duration;
      const u = Math.min(1, f.t);
      const inv = 1 - u;
      f.mesh.position.set(
        inv * inv * f.start.x + 2 * inv * u * f.control.x + u * u * f.end.x,
        inv * inv * f.start.y + 2 * inv * u * f.control.y + u * u * f.end.y,
        inv * inv * f.start.z + 2 * inv * u * f.control.z + u * u * f.end.z
      );
      f.mesh.scale.setScalar(f.reverse ? THREE.MathUtils.lerp(0.32, 1.0, u) : THREE.MathUtils.lerp(1.0, 0.32, u));
      f.mesh.rotation.z = f.reverse ? (1 - u) * 0.45 : u * 0.45;
      if (u >= 1) {
        this.tavernRoot.remove(f.mesh);
        f.mesh.geometry.dispose();
        (f.mesh.material as THREE.Material).dispose();
        f.texture.dispose();
        this.flyingCards.splice(i, 1);
        if (!f.reverse) {
          this.finalizeQuestAcceptance(f.quest);
        }
      }
    }

    // 8. Garrick hologram animation + head tracking + nod/shake/applaud
    for (const mat of this.garrick.holoMaterials) {
      mat.uniforms.uTime.value = this.elapsed;
      const boostTarget = this.hoveredObject === this.garrick.hitMesh ? 0.85 : 0.0;
      mat.uniforms.uBoost.value = THREE.MathUtils.lerp(
        mat.uniforms.uBoost.value,
        boostTarget,
        1 - Math.exp(-8 * dt)
      );
    }
    this.garrick.projectorRing.rotation.z = this.elapsed * 0.6;
    this.garrick.group.position.y = Math.sin(this.elapsed * 1.9) * 0.008;

    if (xb.core.camera) {
      xb.core.camera.getWorldPosition(_tmpCamPos);
      _tmpLocalPos.copy(_tmpCamPos);
      this.garrick.group.worldToLocal(_tmpLocalPos);
      let yaw = THREE.MathUtils.clamp(Math.atan2(_tmpLocalPos.x, _tmpLocalPos.z), -0.85, 0.85);
      let pitch = THREE.MathUtils.clamp(
        -Math.atan2(_tmpLocalPos.y - 0.54, Math.hypot(_tmpLocalPos.x, _tmpLocalPos.z)),
        -0.35,
        0.35
      );
      if (this.garrickMood === 'nod' && this.garrickAnimTimer > 0) {
        pitch += Math.sin(this.elapsed * 10) * 0.14;
      } else if (this.garrickMood === 'shake' && this.garrickAnimTimer > 0) {
        yaw += Math.sin(this.elapsed * 15) * 0.22;
      }
      this.garrick.headGroup.rotation.y = THREE.MathUtils.lerp(
        this.garrick.headGroup.rotation.y,
        yaw,
        1 - Math.exp(-6 * dt)
      );
      this.garrick.headGroup.rotation.x = THREE.MathUtils.lerp(
        this.garrick.headGroup.rotation.x,
        pitch,
        1 - Math.exp(-6 * dt)
      );
    }

    if (this.garrickAnimTimer > 0) {
      this.garrickAnimTimer -= dt;
      if (this.garrickMood === 'applaud') {
        const clap = Math.abs(Math.sin(this.elapsed * 13));
        this.garrick.leftArmGroup.rotation.y = 0.25 + clap * 0.35;
        this.garrick.rightArmGroup.rotation.y = -0.25 - clap * 0.35;
        this.garrick.leftArmGroup.rotation.x = -0.35;
        this.garrick.rightArmGroup.rotation.x = -0.35;
      } else {
        this.garrick.leftArmGroup.rotation.set(0, 0, 0);
        this.garrick.rightArmGroup.rotation.set(0, 0, 0);
      }
      if (this.garrickAnimTimer <= 0) {
        this.garrickMood = 'idle';
        this.garrick.leftArmGroup.rotation.set(0, 0, 0);
        this.garrick.rightArmGroup.rotation.set(0, 0, 0);
      }
    }

    // 9. Golden Slime Weekly Boss squishy bounce + hit flash + orb projectiles
    for (const rig of this.bossRigs.values()) {
      if (!rig.group.visible) continue;
      const bounce = Math.sin(this.elapsed * 3.8 + rig.squishPhase);
      rig.bodyGroup.scale.set(1 - bounce * 0.06, 1 + bounce * 0.08, 1 - bounce * 0.06);
      rig.auraRing.rotation.z = this.elapsed * 0.8;
      if (rig.flashTimer > 0) {
        rig.flashTimer -= dt;
        rig.shellMat.emissive.set(0xffffff);
        rig.shellMat.emissiveIntensity = 0.9;
      } else {
        rig.shellMat.emissive.set(0x8f4e04);
        rig.shellMat.emissiveIntensity = this.hoveredObject === rig.hitMesh ? 0.55 : 0.25;
      }
      const ui = this.bossHpCards.get(rig.unitId);
      if (ui && xb.core.camera) {
        ui.surface.mesh.getWorldPosition(_tmpWorldPos);
        ui.surface.mesh.lookAt(_tmpCamPos.x, _tmpWorldPos.y, _tmpCamPos.z);
      }
    }
    if (this.bossLootMesh && xb.core.camera) {
      this.bossLootMesh.position.y = 0.42 + Math.sin(this.elapsed * 2.4) * 0.03;
      this.bossLootMesh.rotation.y = Math.sin(this.elapsed * 1.4) * 0.25;
    }

    for (let i = this.bossOrbs.length - 1; i >= 0; i--) {
      const orb = this.bossOrbs[i];
      orb.t += dt / orb.duration;
      const u = Math.min(1, orb.t);
      const inv = 1 - u;
      orb.mesh.position.set(
        inv * inv * orb.start.x + 2 * inv * u * orb.control.x + u * u * orb.end.x,
        inv * inv * orb.start.y + 2 * inv * u * orb.control.y + u * u * orb.end.y,
        inv * inv * orb.start.z + 2 * inv * u * orb.control.z + u * u * orb.end.z
      );
      if (u >= 1) {
        this.bossRoot.remove(orb.mesh);
        this.bossOrbs.splice(i, 1);
        this.resolveBossOrbHit(orb.targetId);
      }
    }

    // 10. Verdict confidence count-up (Demo Mode)
    if (this.phase === 'verdict' && this.currentVerdict) {
      this.verdictTimer += dt;
      const p = Math.min(1, this.verdictTimer / 1.35);
      const eased = 1 - Math.pow(1 - p, 2.5);
      this.verdictDisplayPct = Math.round(eased * this.currentVerdict.confidence);
      this.verdictScoreText.text = `CONFIDENCE  ${this.verdictDisplayPct}%`;
      this.verdictBar.value = this.verdictDisplayPct;
      if (Math.floor(this.verdictDisplayPct / 8) > this.lastTickPct) {
        this.lastTickPct = Math.floor(this.verdictDisplayPct / 8);
        this.sound.playVerdictTick(p);
      }
      if (p >= 1 && !this.verdictStamped) this.completeVerdictStamp();
    }

    // 11. Treasure chest materialize, open lid & rising Loot Card (calm glow!)
    if (this.chest.group.visible) {
      this.chestMaterializeProgress = Math.min(1, this.chestMaterializeProgress + dt * 2.2);
      const sc =
        this.chestMaterializeProgress < 1
          ? 0.2 + 0.8 * (1 - Math.pow(1 - this.chestMaterializeProgress, 3))
          : 1.0;
      const hoverScale =
        this.hoveredObject === this.chest.hitMesh && this.phase === 'chest_ready' ? 1.06 : 1.0;
      this.chest.group.scale.setScalar(sc * hoverScale);

      const ringMat = this.chest.magicRing.material as THREE.MeshBasicMaterial;
      ringMat.opacity =
        this.phase === 'chest_ready' ? 0.52 + Math.sin(this.elapsed * 5) * 0.18 : 0.2;
      this.chest.magicRing.rotation.z = this.elapsed * 0.9;

      if (this.chestTargetOpen) {
        this.chestOpenProgress = Math.min(1, this.chestOpenProgress + dt * 1.9);
        const easedOpen = 1 - Math.pow(1 - this.chestOpenProgress, 3);
        this.chest.lidPivot.rotation.x = -easedOpen * 1.92;
        this.chest.innerGlowLight.intensity = easedOpen * 1.55;

        this.lootRevealTimer += dt;
        if (this.lootRevealTimer > 0.18) {
          this.chest.lootCardMesh.visible = true;
          const lift = Math.min(1, (this.lootRevealTimer - 0.18) / 0.85);
          const easedLift = 1 - Math.pow(1 - lift, 3);
          this.chest.lootCardMesh.position.y =
            0.16 + easedLift * 0.26 + Math.sin(this.elapsed * 2.6) * 0.012;
          this.chest.lootCardMesh.rotation.y = Math.sin(this.elapsed * 1.5) * 0.08;
        }
      }
    }

    // 12. Flying XP orbs arching from chest to HUD bar
    for (let i = this.xpOrbs.length - 1; i >= 0; i--) {
      const orb = this.xpOrbs[i];
      orb.t += dt / orb.duration;
      if (orb.t < 0) {
        orb.mesh.visible = false;
        continue;
      }
      orb.mesh.visible = true;
      const u = Math.min(1, orb.t);
      const inv = 1 - u;
      orb.mesh.position.set(
        inv * inv * orb.start.x + 2 * inv * u * orb.control.x + u * u * orb.end.x,
        inv * inv * orb.start.y + 2 * inv * u * orb.control.y + u * u * orb.end.y,
        inv * inv * orb.start.z + 2 * inv * u * orb.control.z + u * u * orb.end.z
      );
      if (u >= 1) {
        this.tavernRoot.remove(orb.mesh);
        this.xpOrbs.splice(i, 1);
      }
    }

    // 13. Smooth XP bar interpolation
    const targetXp =
      this.player.level > this.displayedLevel ? this.player.xpToNext : this.player.xp;
    if (Math.abs(this.displayedXp - targetXp) > 0.5) {
      this.displayedXp = THREE.MathUtils.lerp(this.displayedXp, targetXp, 1 - Math.exp(-5.5 * dt));
      if (Math.abs(Math.round(this.displayedXp) - this.hudLastDrawnXp) >= 2) {
        this.redrawHudCanvas();
      }
    } else if (this.player.level === this.displayedLevel && this.hudLastDrawnXp !== this.player.xp) {
      this.displayedXp = this.player.xp;
      this.redrawHudCanvas();
    }
    if (this.player.level === this.displayedLevel && this.displayedXp > this.player.xp + 2) {
      this.displayedXp = this.player.xp * 0.2;
    }

    // 14. Level-up light pillar decay
    if (this.levelUpTimer > 0) {
      this.levelUpTimer -= dt;
      const frac = Math.max(0, this.levelUpTimer / 3.2);
      if (this.levelUpPillar) {
        (this.levelUpPillar.material as THREE.MeshBasicMaterial).opacity = frac * 0.44;
        this.levelUpPillar.rotation.y = this.elapsed * 1.4;
      }
      if (this.levelUpLight) this.levelUpLight.intensity = frac * 4.4;
      if (this.levelUpTimer <= 0) {
        if (this.levelUpPillar) this.levelUpPillar.visible = false;
        this.hudLevelUpVisible = false;
        this.redrawHudCanvas();
        this.phase = 'chest_opened';
        this.syncBodyState();
      }
    }

    // 15. Burst coins & sparks
    for (let i = this.burstParticles.length - 1; i >= 0; i--) {
      const p = this.burstParticles[i];
      p.life += dt;
      p.vel.y -= 2.9 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotSpeed.x * dt;
      p.mesh.rotation.y += p.rotSpeed.y * dt;
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      p.mesh.scale.setScalar(alpha);
      if (p.life >= p.maxLife) {
        this.tavernRoot.remove(p.mesh);
        this.burstParticles.splice(i, 1);
      }
    }

    if (xb.core.camera) {
      this.speechSurface.mesh.getWorldPosition(_tmpWorldPos);
      this.speechSurface.mesh.lookAt(_tmpCamPos.x, _tmpWorldPos.y, _tmpCamPos.z);
    }
  }

  override dispose(): void {
    this.disposed = true;
    this.authUnsubscribe?.();
    this.authUnsubscribe = null;
    window.removeEventListener('keydown', this.keydownHandler);
    window.removeEventListener('pointerdown', this.pointerUnlockHandler);
    window.removeEventListener('pointerup', this.pointerUpHandler);
    this.domOverlayEl?.remove();
    this.domSignInEl?.remove();
    this.sound.dispose();
    this.ambientParticles?.dispose();
    this.hudSurface?.dispose();
    this.eventBannerSurface?.dispose();
    this.speechSurface?.dispose();
    for (const hp of this.bossHpCards.values()) hp.surface.dispose();
    for (const rig of this.cardRigs) rig.texture.dispose();
    this.inventoryTextures.forEach((t) => t.dispose());
    this.bossLootTex?.dispose();
    this.chest?.lootCardTexture?.dispose();
    this.mats?.dispose();
    this.coinGeo?.dispose();
    this.sparkGeo?.dispose();
    this.orbGeo?.dispose();
    this.goldBurstMat?.dispose();
    this.emberBurstMat?.dispose();
    this.purpleBurstMat?.dispose();
  }
}

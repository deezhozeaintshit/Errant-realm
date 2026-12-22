import * as THREE from 'three';
import { type LootItem, type QuestDefinition } from '../game/data.ts';
import {
  createBrassPlaqueTexture,
  createContactShadowTexture,
  createLeatherRunnerTexture,
  createParticleSpriteTexture,
  createWoodTextures,
  drawLootCardTexture,
  drawQuestCardTexture,
} from './textures.ts';

export interface QuestCardRig {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  faceMesh: THREE.Mesh;
  glowMesh: THREE.Mesh;
  pinMesh: THREE.Mesh;
  waxMesh: THREE.Mesh;
  slotIndex: number;
  quest: QuestDefinition;
  baseLocalPos: THREE.Vector3;
  texture: THREE.CanvasTexture;
}

export interface GarrickRig {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  headGroup: THREE.Group;
  leftArmGroup: THREE.Group;
  rightArmGroup: THREE.Group;
  holoMaterials: THREE.ShaderMaterial[];
  projectorRing: THREE.Mesh;
}

export interface TreasureChestRig {
  group: THREE.Group;
  lidPivot: THREE.Group;
  hitMesh: THREE.Mesh;
  innerGlowLight: THREE.PointLight;
  innerCoreMesh: THREE.Mesh;
  lootCardMesh: THREE.Mesh;
  lootCardTexture: THREE.CanvasTexture | null;
  magicRing: THREE.Mesh;
  setLootItem: (item: LootItem) => void;
}

export interface LanternRig {
  group: THREE.Group;
  flameMesh: THREE.Mesh;
  pointLight: THREE.PointLight;
}

export interface TavernMaterials {
  darkOak: THREE.MeshStandardMaterial;
  warmOak: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  waxRed: THREE.MeshStandardMaterial;
  emberCore: THREE.MeshStandardMaterial;
  purpleRune: THREE.MeshStandardMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  textures: THREE.Texture[];
  dispose: () => void;
}

export function createTavernMaterials(maxAnisotropy = 4): TavernMaterials {
  const darkWood = createWoodTextures('#3b2619', '#1e120a', 5, 42);
  const warmWood = createWoodTextures('#573823', '#2e1b0f', 4, 77);
  const shadowTex = createContactShadowTexture();
  const textures: THREE.Texture[] = [
    darkWood.map,
    darkWood.bumpMap,
    darkWood.roughnessMap,
    warmWood.map,
    warmWood.bumpMap,
    warmWood.roughnessMap,
    shadowTex,
  ];
  for (const t of textures) {
    t.anisotropy = maxAnisotropy;
  }

  const darkOak = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: darkWood.map,
    bumpMap: darkWood.bumpMap,
    bumpScale: 0.008,
    roughnessMap: darkWood.roughnessMap,
    roughness: 0.84,
    metalness: 0.04,
  });

  const warmOak = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: warmWood.map,
    bumpMap: warmWood.bumpMap,
    bumpScale: 0.006,
    roughnessMap: warmWood.roughnessMap,
    roughness: 0.72,
    metalness: 0.06,
  });

  const iron = new THREE.MeshStandardMaterial({
    color: 0x262423,
    roughness: 0.42,
    metalness: 0.82,
  });

  const brass = new THREE.MeshStandardMaterial({
    color: 0xd9a441,
    roughness: 0.42,
    metalness: 0.72,
    emissive: 0x2b1904,
    emissiveIntensity: 0.2,
  });

  const waxRed = new THREE.MeshStandardMaterial({
    color: 0x9b1f22,
    roughness: 0.48,
    metalness: 0.04,
    emissive: 0x220404,
    emissiveIntensity: 0.2,
  });

  const emberCore = new THREE.MeshStandardMaterial({
    color: 0xffd082,
    emissive: 0xe8732a,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  const purpleRune = new THREE.MeshStandardMaterial({
    color: 0xc299ff,
    emissive: 0x9b5cff,
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.3,
  });

  const contactShadow = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });

  return {
    darkOak,
    warmOak,
    iron,
    brass,
    waxRed,
    emberCore,
    purpleRune,
    contactShadow,
    textures,
    dispose: () => {
      darkOak.dispose();
      warmOak.dispose();
      iron.dispose();
      brass.dispose();
      waxRed.dispose();
      emberCore.dispose();
      purpleRune.dispose();
      contactShadow.dispose();
      textures.forEach((t) => t.dispose());
    },
  };
}

/**
 * Circular tabletop leather runner mat + stoneware mug & beeswax candle props.
 */
export function buildTavernTableBase(mats: TavernMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Tavern table base';

  const runnerTex = createLeatherRunnerTexture();
  mats.textures.push(runnerTex);
  const runnerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: runnerTex,
    roughness: 0.86,
    metalness: 0.08,
  });

  // Low beveled tabletop mat sitting flush at y = 0 with solid dark-oak rim skirt
  const skirtMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.715, 0.725, 0.036, 48),
    mats.darkOak
  );
  skirtMesh.position.y = -0.012;
  skirtMesh.scale.set(1.24, 1, 0.76);
  group.add(skirtMesh);

  const matMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.71, 0.014, 48), runnerMat);
  matMesh.position.y = 0.007;
  matMesh.receiveShadow = true;
  matMesh.scale.set(1.24, 1, 0.76);
  group.add(matMesh);

  // Brass rim trim ring
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.685, 0.006, 10, 64), mats.brass);
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(1.23, 0.755, 1);
  rim.position.y = 0.014;
  group.add(rim);

  // Grounded ceramic tavern mug (left corner foreground)
  const mug = new THREE.Group();
  mug.position.set(-0.56, 0.014, 0.19);
  mug.rotation.y = 0.55;
  const mugShadow = new THREE.Mesh(new THREE.CircleGeometry(0.065, 20), mats.contactShadow);
  mugShadow.rotation.x = -Math.PI / 2;
  mugShadow.position.y = 0.002;
  const mugBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.042, 0.092, 16),
    new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.72, metalness: 0.08 })
  );
  mugBody.position.y = 0.046;
  mugBody.castShadow = true;
  const mugBand1 = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.003, 8, 20), mats.brass);
  mugBand1.rotation.x = Math.PI / 2;
  mugBand1.position.y = 0.072;
  const mugBand2 = mugBand1.clone();
  mugBand2.position.y = 0.022;
  const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0055, 8, 16, Math.PI), mats.iron);
  mugHandle.rotation.z = -Math.PI / 2;
  mugHandle.position.set(0.039, 0.047, 0);
  mug.add(mugShadow, mugBody, mugBand1, mugBand2, mugHandle);
  group.add(mug);

  // Short brass candleholder with glowing flame stub (left edge)
  const candle = new THREE.Group();
  candle.position.set(-0.46, 0.014, 0.08);
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.012, 18), mats.brass);
  dish.position.y = 0.006;
  const wax = new THREE.Mesh(
    new THREE.CylinderGeometry(0.019, 0.021, 0.078, 14),
    new THREE.MeshStandardMaterial({ color: 0xe8d9b5, roughness: 0.65, emissive: 0x452008, emissiveIntensity: 0.3 })
  );
  wax.position.y = 0.05;
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.028, 10), mats.emberCore);
  flame.position.y = 0.102;
  candle.add(dish, wax, flame);
  group.add(candle);

  // Subtle wax seal stamp prop resting next to the board
  const stamper = new THREE.Group();
  stamper.position.set(0.32, 0.014, 0.25);
  stamper.rotation.y = -0.4;
  const stamperBase = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.014, 16), mats.brass);
  stamperBase.position.y = 0.007;
  const stamperNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.048, 12), mats.warmOak);
  stamperNeck.position.y = 0.038;
  const stamperKnob = new THREE.Mesh(new THREE.SphereGeometry(0.013, 12, 10), mats.waxRed);
  stamperKnob.position.y = 0.068;
  stamper.add(stamperBase, stamperNeck, stamperKnob);
  group.add(stamper);

  return group;
}

/**
 * Multi-part wooden tavern quest board with eaves roof, iron brackets,
 * brass title plaque, drag rail, arcane rune trim, and warm hanging lantern.
 */
export function buildQuestBoard(mats: TavernMaterials): {
  group: THREE.Group;
  dragHandle: THREE.Mesh;
  lantern: LanternRig;
  cardAnchors: THREE.Vector3[];
} {
  const group = new THREE.Group();
  group.name = 'Tavern Quest Board';

  const boardW = 0.96;
  const boardH = 0.48;
  const boardY = 0.34; // center height above table base

  // Contact shadow disc
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.38), mats.contactShadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.016, 0);
  group.add(shadow);

  // Two grounded flared pedestal feet (left & right)
  for (const side of [-1, 1]) {
    const px = side * (boardW * 0.46);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.036, 0.24), mats.darkOak);
    foot.position.set(px, 0.032, 0);
    foot.castShadow = true;
    foot.receiveShadow = true;
    group.add(foot);

    // Angled knee braces
    const braceF = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.11, 0.025), mats.warmOak);
    braceF.position.set(px, 0.08, 0.055);
    braceF.rotation.x = -0.58;
    const braceB = braceF.clone();
    braceB.position.z = -0.055;
    braceB.rotation.x = 0.58;
    group.add(braceF, braceB);

    // Vertical main posts
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.59, 0.052), mats.darkOak);
    post.position.set(px, 0.31, 0);
    post.castShadow = true;
    group.add(post);

    // Iron base collar
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.026, 0.06), mats.iron);
    collar.position.set(px, 0.06, 0);
    group.add(collar);
  }

  // Plank backing panel
  const backing = new THREE.Mesh(new THREE.BoxGeometry(boardW - 0.08, boardH - 0.06, 0.026), mats.warmOak);
  backing.position.set(0, boardY, -0.008);
  backing.receiveShadow = true;
  backing.castShadow = true;
  group.add(backing);

  // Dark inner cork/felt notice surface
  const feltMat = new THREE.MeshStandardMaterial({
    color: 0x261c15,
    roughness: 0.94,
    metalness: 0.02,
  });
  const felt = new THREE.Mesh(new THREE.BoxGeometry(boardW - 0.12, boardH - 0.1, 0.008), feltMat);
  felt.position.set(0, boardY, 0.008);
  felt.receiveShadow = true;
  group.add(felt);

  // Chamfered perimeter beams
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.06, 0.048, 0.072), mats.darkOak);
  topBeam.position.set(0, boardY + boardH / 2, 0);
  topBeam.castShadow = true;
  const botBeam = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.06, 0.044, 0.072), mats.darkOak);
  botBeam.position.set(0, boardY - boardH / 2, 0);
  botBeam.castShadow = true;
  group.add(topBeam, botBeam);

  // Sloped tavern eaves roof shingle cap
  const eavesFront = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.16, 0.026, 0.15), mats.darkOak);
  eavesFront.position.set(0, boardY + boardH / 2 + 0.042, 0.05);
  eavesFront.rotation.x = 0.28;
  eavesFront.castShadow = true;
  const eavesBack = eavesFront.clone();
  eavesBack.position.z = -0.05;
  eavesBack.rotation.x = -0.28;
  const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.18, 0.026, 0.04), mats.iron);
  ridgeCap.position.set(0, boardY + boardH / 2 + 0.066, 0);
  group.add(eavesFront, eavesBack, ridgeCap);

  // Forged iron corner brackets + brass bolts
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const bx = sx * (boardW / 2 - 0.032);
      const by = boardY + sy * (boardH / 2 - 0.01);
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.052, 0.078), mats.iron);
      bracket.position.set(bx, by, 0);
      group.add(bracket);
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 8), mats.brass);
      rivet.position.set(bx, by, 0.041);
      group.add(rivet);
    }
  }

  // Subtle single purple plasma magic rune line embedded beneath top beam
  const runeStrip = new THREE.Mesh(new THREE.BoxGeometry(boardW - 0.22, 0.005, 0.006), mats.purpleRune);
  runeStrip.position.set(0, boardY + boardH / 2 - 0.032, 0.016);
  group.add(runeStrip);

  // Brass engraved plaque centered on top beam
  const plaqueTex = createBrassPlaqueTexture('ERRANT REALM');
  mats.textures.push(plaqueTex);
  const plaqueMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: plaqueTex,
    roughness: 0.56,
    metalness: 0.35,
  });
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.062, 0.014), plaqueMat);
  plaque.position.set(0, boardY + boardH / 2 + 0.004, 0.042);
  group.add(plaque);

  // Drag hit surface on the wood frame & top beam so grabbing the board moves the whole corner
  const dragHandle = new THREE.Mesh(
    new THREE.BoxGeometry(boardW + 0.12, 0.11, 0.12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  dragHandle.name = 'Drag Quest Board';
  dragHandle.position.set(0, boardY + boardH / 2 + 0.03, 0.01);
  group.add(dragHandle);

  // Hanging wrought-iron lantern arm (top-left of board)
  const lantern = buildLantern(mats);
  lantern.group.position.set(-boardW / 2 - 0.085, boardY + boardH / 2 - 0.02, 0.055);
  group.add(lantern.group);

  // Three card anchor slots in local board coordinates
  const cardAnchors = [
    new THREE.Vector3(-0.275, boardY - 0.008, 0.026),
    new THREE.Vector3(0.0, boardY - 0.008, 0.026),
    new THREE.Vector3(0.275, boardY - 0.008, 0.026),
  ];

  return { group, dragHandle, lantern, cardAnchors };
}

function buildLantern(mats: TavernMaterials): LanternRig {
  const group = new THREE.Group();
  group.name = 'Tavern Lantern';

  // Bracket arm
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.016, 0.016), mats.iron);
  arm.position.set(0.05, 0.02, 0);
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.004, 6, 12), mats.iron);
  hook.position.set(-0.012, 0.008, 0);
  group.add(arm, hook);

  // Lantern cap & base
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.044, 6), mats.iron);
  cap.position.set(-0.012, -0.022, 0);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.022, 6), mats.iron);
  base.position.set(-0.012, -0.118, 0);
  group.add(cap, base);

  // Four corner struts
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.088, 6), mats.iron);
    strut.position.set(-0.012 + Math.cos(a) * 0.036, -0.072, Math.sin(a) * 0.036);
    group.add(strut);
  }

  // Amber glass housing
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.074, 8),
    new THREE.MeshStandardMaterial({
      color: 0xffd27a,
      emissive: 0xe68425,
      emissiveIntensity: 0.9,
      transparent: true,
      opacity: 0.48,
      roughness: 0.15,
    })
  );
  glass.position.set(-0.012, -0.072, 0);
  group.add(glass);

  // Inner ember flame core
  const flameMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.016, 0), mats.emberCore);
  flameMesh.position.set(-0.012, -0.076, 0);
  group.add(flameMesh);

  // Soft warm tavern light illuminating board without washing out parchment ink
  const pointLight = new THREE.PointLight(0xffa74d, 1.05, 2.8, 2.0);
  pointLight.position.set(0.06, -0.06, 0.32);
  group.add(pointLight);

  return { group, flameMesh, pointLight };
}

/**
 * Physical parchment quest card pinned to the board with a brass tack and hover aura.
 */
export function buildQuestCardRig(
  quest: QuestDefinition,
  slotIndex: number,
  localPos: THREE.Vector3,
  mats: TavernMaterials
): QuestCardRig {
  const group = new THREE.Group();
  group.name = `Quest Card: ${quest.title}`;
  group.position.copy(localPos);

  const w = 0.235;
  const h = 0.312;

  const texture = drawQuestCardTexture(quest);
  texture.anisotropy = 4;

  // Soft hover glow rim behind card
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xf2c96b,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const glowMesh = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.026, h + 0.026), glowMat);
  glowMesh.position.z = -0.004;
  group.add(glowMesh);

  // Thin curved parchment body
  const cardGeo = new THREE.BoxGeometry(w, h, 0.006, 1, 6, 1);
  const posAttr = cardGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const py = posAttr.getY(i);
    // Very slight gentle curl at bottom edge for tactile realism
    const t = (h / 2 - py) / h;
    const curl = Math.pow(Math.max(0, t), 2.4) * 0.012;
    posAttr.setZ(i, posAttr.getZ(i) + curl);
  }
  cardGeo.computeVertexNormals();

  const paperBack = new THREE.MeshStandardMaterial({
    color: 0xd9bf8d,
    roughness: 0.92,
    metalness: 0.0,
  });
  const paperFront = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: texture,
    roughness: 0.92,
    metalness: 0.0,
    emissive: 0x1a1208,
    emissiveIntensity: 0.03,
  });

  const faceMesh = new THREE.Mesh(cardGeo, [
    paperBack,
    paperBack,
    paperBack,
    paperBack,
    paperFront,
    paperBack,
  ]);
  faceMesh.castShadow = true;
  group.add(faceMesh);

  // Brass thumbtack pin holding top center
  const pinMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.008, 0.01, 14), mats.brass);
  pinMesh.rotation.x = Math.PI / 2;
  pinMesh.position.set(0, h / 2 - 0.022, 0.008);
  group.add(pinMesh);

  // Small decorative red wax ribbon seal (toggled brighter when accepted)
  const waxMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.008, 14), mats.waxRed);
  waxMesh.rotation.x = Math.PI / 2;
  waxMesh.position.set(w / 2 - 0.036, -h / 2 + 0.04, 0.014);
  waxMesh.visible = false;
  group.add(waxMesh);

  // Dedicated generous hit mesh for reliable pinch & simulator click
  const hitMesh = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.018, h + 0.018, 0.035),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitMesh.name = `Hit Quest ${quest.title}`;
  hitMesh.userData = { kind: 'quest-card', slotIndex };
  group.add(hitMesh);

  return {
    group,
    hitMesh,
    faceMesh,
    glowMesh,
    pinMesh,
    waxMesh,
    slotIndex,
    quest,
    baseLocalPos: localPos.clone(),
    texture,
  };
}

function createHologramShaderMaterial(
  baseColorHex: number,
  rimColorHex: number,
  opacity = 0.88
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: new THREE.Color(baseColorHex) },
      uRimColor: { value: new THREE.Color(rimColorHex) },
      uOpacity: { value: opacity },
      uBoost: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      varying vec3 vPosLocal;
      void main() {
        vPosLocal = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDirW = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uBaseColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      uniform float uBoost;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      varying vec3 vPosLocal;
      void main() {
        float ndotv = abs(dot(normalize(vNormalW), normalize(vViewDirW)));
        float fresnel = pow(1.0 - ndotv, 2.2);
        // Subtle calm scanlines for hologram feel without harsh flicker
        float scan = 0.90 + 0.10 * sin(vPosLocal.y * 190.0 - uTime * 3.2);
        vec3 col = mix(uBaseColor, uRimColor, fresnel * 0.88 + uBoost * 0.35);
        col *= scan;
        col += uRimColor * (fresnel * 0.42 + uBoost * 0.22);
        float alpha = clamp(uOpacity * (0.72 + fresnel * 0.32), 0.38, 0.98);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Stylized low-poly hologram figure of Garrick, the Tavern Keeper:
 * apron, rolled sleeves, crossed arms, faceted beard/brow, head turns to player.
 */
export function buildGarrickHologram(mats: TavernMaterials): GarrickRig {
  const group = new THREE.Group();
  group.name = 'Garrick the Tavern Keeper';

  // Grounded brass & obsidian hologram projector puck
  const puckShadow = new THREE.Mesh(new THREE.CircleGeometry(0.145, 24), mats.contactShadow);
  puckShadow.rotation.x = -Math.PI / 2;
  puckShadow.position.y = 0.016;
  const puckBase = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.132, 0.024, 24), mats.iron);
  puckBase.position.y = 0.026;
  const puckTrim = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.006, 8, 32), mats.brass);
  puckTrim.rotation.x = Math.PI / 2;
  puckTrim.position.y = 0.038;
  const projectorRing = new THREE.Mesh(
    new THREE.RingGeometry(0.068, 0.095, 32),
    new THREE.MeshBasicMaterial({
      color: 0x9b5cff,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  projectorRing.rotation.x = -Math.PI / 2;
  projectorRing.position.y = 0.04;
  group.add(puckShadow, puckBase, puckTrim, projectorRing);

  // Stylized hologram materials: warm tavern tones with restrained purple plasma rim
  const skinMat = createHologramShaderMaterial(0xe0b28c, 0x9b5cff, 0.95);
  const shirtMat = createHologramShaderMaterial(0xe0d4bc, 0xb287ff, 0.95);
  const apronMat = createHologramShaderMaterial(0x5a3925, 0xd9a441, 0.96);
  const beardMat = createHologramShaderMaterial(0x453022, 0x9b5cff, 0.96);
  const bootsMat = createHologramShaderMaterial(0x281c16, 0x9b5cff, 0.96);
  const holoMaterials = [skinMat, shirtMat, apronMat, beardMat, bootsMat];

  // Lower body / trousers + boots standing on projector puck
  const torsoBaseY = 0.052;
  const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.17, 7), bootsMat);
  legL.position.set(-0.042, torsoBaseY + 0.085, 0);
  const legR = legL.clone();
  legR.position.x = 0.042;
  group.add(legL, legR);

  // Apron lower skirt covering thighs
  const apronSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.18, 7), apronMat);
  apronSkirt.position.set(0, torsoBaseY + 0.155, 0.008);
  group.add(apronSkirt);

  // Broad stylized tavern-keeper torso (rolled linen shirt)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.086, 0.21, 7), shirtMat);
  torso.position.set(0, torsoBaseY + 0.31, 0);
  group.add(torso);

  // Apron bib front + neck strap + waist tie
  const bib = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.165, 0.032), apronMat);
  bib.position.set(0, torsoBaseY + 0.305, 0.082);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.094, 0.024, 7), bootsMat);
  belt.position.set(0, torsoBaseY + 0.23, 0);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.028, 0.018), mats.brass);
  buckle.position.set(0, torsoBaseY + 0.23, 0.095);
  group.add(bib, belt, buckle);

  // Crossed arms with rolled sleeves!
  const leftArmGroup = new THREE.Group();
  leftArmGroup.position.set(-0.118, torsoBaseY + 0.375, 0.015);
  const lSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.085, 6), shirtMat);
  lSleeve.rotation.z = 0.45;
  lSleeve.rotation.x = 0.35;
  lSleeve.position.set(-0.012, -0.025, 0.025);
  const lRoll = new THREE.Mesh(new THREE.TorusGeometry(0.033, 0.011, 6, 8), shirtMat);
  lRoll.position.set(-0.012, -0.06, 0.048);
  lRoll.rotation.x = Math.PI / 2 - 0.35;
  const lForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, 0.16, 6), skinMat);
  lForearm.rotation.z = Math.PI / 2 - 0.12;
  lForearm.position.set(0.075, -0.075, 0.095);
  leftArmGroup.add(lSleeve, lRoll, lForearm);
  group.add(leftArmGroup);

  const rightArmGroup = new THREE.Group();
  rightArmGroup.position.set(0.118, torsoBaseY + 0.375, 0.015);
  const rSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.085, 6), shirtMat);
  rSleeve.rotation.z = -0.45;
  rSleeve.rotation.x = 0.35;
  rSleeve.position.set(0.012, -0.025, 0.025);
  const rRoll = new THREE.Mesh(new THREE.TorusGeometry(0.033, 0.011, 6, 8), shirtMat);
  rRoll.position.set(0.012, -0.06, 0.048);
  rRoll.rotation.x = Math.PI / 2 - 0.35;
  const rForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, 0.16, 6), skinMat);
  rForearm.rotation.z = -Math.PI / 2 + 0.12;
  rForearm.position.set(-0.075, -0.06, 0.105);
  rightArmGroup.add(rSleeve, rRoll, rForearm);
  group.add(rightArmGroup);

  // Articulated Head Group (smoothly turns to look at the player!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, torsoBaseY + 0.44, 0.005);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.04, 6), skinMat);
  neck.position.y = 0.01;
  const cranium = new THREE.Mesh(new THREE.DodecahedronGeometry(0.074, 0), skinMat);
  cranium.position.y = 0.078;
  cranium.scale.set(0.95, 1.08, 1.0);

  // Stylized warm hair & full low-poly tavern keeper beard
  const hair = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.078, 0.046, 7), beardMat);
  hair.position.set(0, 0.124, -0.008);
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.062, 0.1, 6), beardMat);
  beard.rotation.x = Math.PI;
  beard.position.set(0, 0.028, 0.036);
  const mustache = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.018, 0.022), beardMat);
  mustache.position.set(0, 0.056, 0.068);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.028, 5), skinMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0.076, 0.078);

  // Expressive glowing gold eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf7d786 });
  const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.009, 0.008), eyeMat);
  eyeL.position.set(-0.024, 0.09, 0.066);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.024;
  // Stern friendly brows
  const browL = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.008, 0.012), beardMat);
  browL.position.set(-0.025, 0.104, 0.068);
  browL.rotation.z = 0.1;
  const browR = browL.clone();
  browR.position.x = 0.025;
  browR.rotation.z = -0.1;

  headGroup.add(neck, cranium, hair, beard, mustache, nose, eyeL, eyeR, browL, browR);
  group.add(headGroup);

  // Generous invisible hit cylinder for pinching/clicking Garrick
  const hitMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.15, 0.66, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitMesh.name = 'Hit Garrick';
  hitMesh.position.y = 0.34;
  hitMesh.userData = { kind: 'garrick' };
  group.add(hitMesh);

  return { group, hitMesh, headGroup, leftArmGroup, rightArmGroup, holoMaterials, projectorRing };
}

/**
 * Ornate tabletop Treasure Chest that materializes after proof verdict SUCCESS.
 */
export function buildTreasureChest(mats: TavernMaterials): TreasureChestRig {
  const group = new THREE.Group();
  group.name = 'Loot Treasure Chest';
  group.visible = false;

  const w = 0.28;
  const h = 0.145;
  const d = 0.19;

  // Ground contact shadow
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.22, 24), mats.contactShadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.016;
  group.add(shadow);

  // Arcane gold/purple materialization ring on table
  const magicRing = new THREE.Mesh(
    new THREE.RingGeometry(0.17, 0.21, 36),
    new THREE.MeshBasicMaterial({
      color: 0xf2c96b,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  magicRing.rotation.x = -Math.PI / 2;
  magicRing.position.y = 0.019;
  group.add(magicRing);

  // Main chest lower box
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.darkOak);
  body.position.y = 0.014 + h / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Brass corner straps on body
  for (const sx of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.028, h + 0.008, d + 0.01), mats.brass);
    strap.position.set(sx * (w / 2 - 0.032), 0.014 + h / 2, 0);
    group.add(strap);
  }
  const midTrim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.01, 0.016, d + 0.012), mats.brass);
  midTrim.position.y = 0.014 + h - 0.006;
  group.add(midTrim);

  // Front ornate lock plate & glowing purple rune keyhole
  const lockPlate = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.068, 0.016), mats.brass);
  lockPlate.position.set(0, 0.014 + h - 0.022, d / 2 + 0.006);
  const keyhole = new THREE.Mesh(new THREE.OctahedronGeometry(0.01, 0), mats.purpleRune);
  keyhole.position.set(0, 0.014 + h - 0.022, d / 2 + 0.017);
  group.add(lockPlate, keyhole);

  // Glowing golden treasure interior visible when lid opens
  const innerCoreMesh = new THREE.Mesh(
    new THREE.BoxGeometry(w - 0.05, 0.018, d - 0.05),
    new THREE.MeshBasicMaterial({ color: 0xffd26b, transparent: true, opacity: 0.92 })
  );
  innerCoreMesh.position.y = 0.014 + h - 0.004;
  group.add(innerCoreMesh);

  const innerGlowLight = new THREE.PointLight(0xffcb5c, 0, 2.2, 2);
  innerGlowLight.position.set(0, 0.014 + h + 0.06, 0.04);
  group.add(innerGlowLight);

  // Arched hinged lid rotating cleanly at the back edge
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.014 + h, -d / 2);

  const lidCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(d / 2, d / 2, w + 0.004, 14, 1, false, 0, Math.PI),
    mats.darkOak
  );
  lidCyl.rotation.z = Math.PI / 2;
  lidCyl.rotation.x = Math.PI / 2;
  lidCyl.position.set(0, 0, d / 2);
  lidCyl.castShadow = true;
  lidPivot.add(lidCyl);

  for (const sx of [-1, 1]) {
    const lidBand = new THREE.Mesh(
      new THREE.CylinderGeometry(d / 2 + 0.006, d / 2 + 0.006, 0.028, 14, 1, false, 0, Math.PI),
      mats.brass
    );
    lidBand.rotation.z = Math.PI / 2;
    lidBand.rotation.x = Math.PI / 2;
    lidBand.position.set(sx * (w / 2 - 0.032), 0, d / 2);
    lidPivot.add(lidBand);
  }
  const frontLip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.012, 0.018, 0.016), mats.brass);
  frontLip.position.set(0, 0.006, d + 0.002);
  lidPivot.add(frontLip);
  group.add(lidPivot);

  // Rising 3D Loot Card (initially tucked inside chest)
  const lootGeo = new THREE.BoxGeometry(0.32, 0.225, 0.007);
  const lootBackMat = new THREE.MeshStandardMaterial({ color: 0x1e1610, roughness: 0.7, metalness: 0.4 });
  const lootFrontMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.08,
    emissive: 0x2a1d08,
    emissiveIntensity: 0.12,
  });
  const lootCardMesh = new THREE.Mesh(lootGeo, [
    lootBackMat,
    lootBackMat,
    lootBackMat,
    lootBackMat,
    lootFrontMat,
    lootBackMat,
  ]);
  lootCardMesh.position.set(0, 0.16, 0);
  lootCardMesh.visible = false;
  group.add(lootCardMesh);

  // Hit box for opening chest
  const hitMesh = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.06, h + 0.14, d + 0.08),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitMesh.name = 'Hit Treasure Chest';
  hitMesh.position.y = 0.13;
  hitMesh.userData = { kind: 'chest' };
  group.add(hitMesh);

  const rig: TreasureChestRig = {
    group,
    lidPivot,
    hitMesh,
    innerGlowLight,
    innerCoreMesh,
    lootCardMesh,
    lootCardTexture: null,
    magicRing,
    setLootItem(item: LootItem) {
      if (rig.lootCardTexture) rig.lootCardTexture.dispose();
      const tex = drawLootCardTexture(item);
      tex.anisotropy = 4;
      rig.lootCardTexture = tex;
      lootFrontMat.map = tex;
      lootFrontMat.emissive.set(item.glowColor);
      lootFrontMat.emissiveIntensity = 0.08;
      lootFrontMat.needsUpdate = true;
    },
  };

  return rig;
}

export interface GoldenSlimeRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  hitMesh: THREE.Mesh;
  shellMat: THREE.MeshPhysicalMaterial;
  coreMat: THREE.MeshBasicMaterial;
  auraRing: THREE.Mesh;
  unitId: 'prime' | 'split-left' | 'split-right';
  flashTimer: number;
  squishPhase: number;
}

/**
 * Weekly Boss: dog-sized shimmering Golden Slime standing on the floor.
 */
export function buildGoldenSlimeRig(
  unitId: GoldenSlimeRig['unitId'],
  mats: TavernMaterials,
  scale = 1.0
): GoldenSlimeRig {
  const group = new THREE.Group();
  group.name = `Golden Slime (${unitId})`;
  group.scale.setScalar(scale);

  // Soft floor contact shadow
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.36, 28), mats.contactShadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.008;
  group.add(shadow);

  // Glowing golden boss aura ring on floor
  const auraRing = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.34, 36),
    new THREE.MeshBasicMaterial({
      color: 0xffbe2e,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.012;
  group.add(auraRing);

  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  // Glowing molten amber core floating inside the jelly
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffe48f,
    transparent: true,
    opacity: 0.9,
  });
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.145, 1), coreMat);
  core.position.set(0, 0.19, 0);
  bodyGroup.add(core);

  // Glossy dog-sized golden gelatinous dome
  const shellMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4b929,
    emissive: 0x8f4e04,
    emissiveIntensity: 0.25,
    roughness: 0.16,
    metalness: 0.32,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
    transparent: true,
    opacity: 0.82,
  });

  const domeGeo = new THREE.SphereGeometry(0.27, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.66);
  domeGeo.scale(1.06, 0.96, 1.04);
  const dome = new THREE.Mesh(domeGeo, shellMat);
  dome.position.y = 0.14;
  dome.castShadow = true;
  bodyGroup.add(dome);

  // Squished jelly puddle skirt grounding it smoothly to the floor
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.245, 0.31, 0.14, 24),
    shellMat
  );
  skirt.position.y = 0.07;
  bodyGroup.add(skirt);

  // Expressive dark-obsidian eyes with tiny gold pupils
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x160f08, roughness: 0.2, metalness: 0.3 });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0xffdf7a });
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), eyeMat);
    eye.position.set(sx * 0.088, 0.22, 0.225);
    eye.scale.set(0.9, 1.15, 0.55);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), pupilMat);
    glint.position.set(sx * 0.088 + 0.008, 0.232, 0.242);
    bodyGroup.add(eye, glint);
  }

  // Stylized miniature Sovereign Crown perched atop the slime
  const crownGroup = new THREE.Group();
  crownGroup.position.set(0, 0.39, 0);
  crownGroup.rotation.z = 0.08;
  const crownBand = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.075, 0.04, 12), mats.brass);
  crownGroup.add(crownBand);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.062, 5), mats.brass);
    spike.position.set(Math.cos(a) * 0.076, 0.042, Math.sin(a) * 0.076);
    crownGroup.add(spike);
  }
  const crownGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.018, 0), mats.purpleRune);
  crownGem.position.set(0, 0.02, 0.084);
  crownGroup.add(crownGem);
  bodyGroup.add(crownGroup);

  // Generous hit sphere for pinching/clicking to throw quest-completion orbs
  const hitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.36, 12, 10),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitMesh.name = `Hit Golden Slime ${unitId}`;
  hitMesh.position.y = 0.22;
  hitMesh.userData = { kind: 'boss', unitId };
  group.add(hitMesh);

  return {
    group,
    bodyGroup,
    hitMesh,
    shellMat,
    coreMat,
    auraRing,
    unitId,
    flashTimer: 0,
    squishPhase: Math.random() * Math.PI * 2,
  };
}

export interface AmbientParticleSystem {
  points: THREE.Points;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

/**
 * Soft drifting tavern dust motes & warm rising embers in the corner air.
 */
export function buildAmbientParticles(count = 75): AmbientParticleSystem {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  const phases = new Float32Array(count);

  const warmGold = new THREE.Color(0xf2c96b);
  const ember = new THREE.Color(0xe86b2a);
  const magic = new THREE.Color(0x9b5cff);
  const dust = new THREE.Color(0xdcc8a4);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 1.65;
    positions[i * 3 + 1] = Math.random() * 0.95;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 0.95;
    speeds[i] = 0.025 + Math.random() * 0.055;
    phases[i] = Math.random() * Math.PI * 2;

    const r = Math.random();
    const c = r < 0.42 ? warmGold : r < 0.7 ? ember : r < 0.85 ? dust : magic;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const spriteTex = createParticleSpriteTexture();
  const mat = new THREE.PointsMaterial({
    size: 0.022,
    map: spriteTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'Tavern Dust and Embers';

  return {
    points,
    update(dt: number, elapsed: number) {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        let y = pos.getY(i) + speeds[i] * dt;
        const x = pos.getX(i) + Math.sin(elapsed * 0.7 + phases[i]) * 0.0007;
        if (y > 1.05) {
          y = 0.04;
        }
        pos.setXY(i, x, y);
      }
      pos.needsUpdate = true;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      spriteTex.dispose();
    },
  };
}

export interface BurstParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  rotSpeed: THREE.Vector3;
}

export interface XpOrbFlight {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  control: THREE.Vector3;
  end: THREE.Vector3;
  t: number;
  duration: number;
}

import * as THREE from 'three';
import {
  ATTRIBUTE_COLORS,
  ATTRIBUTE_LABELS,
  type LootItem,
  type PlayerState,
  type QuestDefinition,
} from '../game/data.ts';
import { formatDifficultyPips, type StreakBonusStatus } from '../game/rules.ts';

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface WoodTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function createWoodTextures(
  baseHex = '#4a3120',
  grainHex = '#2a1a10',
  planks = 5,
  seed = 42
): WoodTextureSet {
  const size = 512;
  const rand = seededRandom(seed);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c8c8c8'; // ~0.78 roughness
  rCtx.fillRect(0, 0, size, size);

  const plankW = size / planks;
  for (let p = 0; p < planks; p++) {
    const x0 = p * plankW;
    // Slight per-plank tonal warmth shift
    const shade = (rand() - 0.5) * 20;
    ctx.fillStyle = shade > 0 ? `rgba(255,210,160,${shade / 300})` : `rgba(10,5,0,${-shade / 180})`;
    ctx.fillRect(x0, 0, plankW, size);

    // Wood grain streaks
    for (let i = 0; i < 65; i++) {
      const gx = x0 + rand() * plankW;
      const alpha = 0.08 + rand() * 0.16;
      ctx.strokeStyle = grainHex;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 0.8 + rand() * 2.2;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      const drift = (rand() - 0.5) * 14;
      ctx.bezierCurveTo(
        gx + drift * 0.5,
        size * 0.33,
        gx - drift * 0.6,
        size * 0.66,
        gx + drift * 0.3,
        size
      );
      ctx.stroke();

      bCtx.strokeStyle = rand() > 0.5 ? '#666666' : '#a0a0a0';
      bCtx.globalAlpha = 0.25;
      bCtx.lineWidth = ctx.lineWidth;
      bCtx.beginPath();
      bCtx.moveTo(gx, 0);
      bCtx.lineTo(gx + drift * 0.25, size);
      bCtx.stroke();
    }
    ctx.globalAlpha = 1;
    bCtx.globalAlpha = 1;

    // Occasional knot
    if (rand() > 0.45) {
      const kx = x0 + plankW * (0.25 + rand() * 0.5);
      const ky = size * (0.15 + rand() * 0.7);
      const kr = 8 + rand() * 14;
      const grad = ctx.createRadialGradient(kx, ky, 1, kx, ky, kr);
      grad.addColorStop(0, 'rgba(20,11,6,0.72)');
      grad.addColorStop(1, 'rgba(20,11,6,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(kx, ky, kr * 0.55, kr * 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Seam groove between planks
    if (p > 0) {
      ctx.fillStyle = 'rgba(12, 7, 4, 0.78)';
      ctx.fillRect(x0 - 2, 0, 4, size);
      ctx.fillStyle = 'rgba(255, 210, 150, 0.08)';
      ctx.fillRect(x0 + 2, 0, 2, size);
      bCtx.fillStyle = '#181818';
      bCtx.fillRect(x0 - 2, 0, 4, size);
      rCtx.fillStyle = '#f0f0f0';
      rCtx.fillRect(x0 - 3, 0, 6, size);
    }
  }

  // Subtle horizontal plank wear
  for (let i = 0; i < 40; i++) {
    const wy = rand() * size;
    const wx = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,220,170,0.04)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect(wx, wy, 20 + rand() * 60, 2);
    rCtx.fillStyle = 'rgba(130,130,130,0.3)';
    rCtx.fillRect(wx, wy, 20 + rand() * 60, 3);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap, roughnessMap };
}

export function createLeatherRunnerTexture(): THREE.CanvasTexture {
  const size = 512;
  const rand = seededRandom(101);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#201813';
  ctx.fillRect(0, 0, size, size);

  // Fine grain speckles
  for (let i = 0; i < 4000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,225,180,0.03)' : 'rgba(0,0,0,0.09)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Concentric antique gold rune circles around tabletop mat
  const cx = size / 2;
  const cy = size / 2;
  ctx.strokeStyle = 'rgba(217, 164, 65, 0.36)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.45, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(217, 164, 65, 0.18)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.415, 0, Math.PI * 2);
  ctx.stroke();

  // Stitched border ticks
  ctx.strokeStyle = 'rgba(220, 178, 92, 0.45)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 64; i++) {
    const a0 = (i / 64) * Math.PI * 2;
    const a1 = a0 + 0.045;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.47, a0, a1);
    ctx.stroke();
  }

  // Subtle compass rose center mark
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(155, 92, 255, 0.18)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(0, 26);
    ctx.lineTo(0, 92);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 110, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(6, 4, 3, 0.72)');
  grad.addColorStop(0.55, 'rgba(8, 5, 3, 0.34)');
  grad.addColorStop(1, 'rgba(8, 5, 3, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createParticleSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.32, 'rgba(255,244,210,0.85)');
  grad.addColorStop(0.68, 'rgba(255,200,120,0.22)');
  grad.addColorStop(1, 'rgba(255,180,80,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): number {
  const words = text.split(' ');
  let line = '';
  let cy = y;
  for (let i = 0; i < words.length; i++) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && i > 0) {
      ctx.fillText(line, x, cy);
      line = words[i];
      cy += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, cy);
    cy += lineHeight;
  }
  return cy;
}

const PARCHMENT_PALETTES = {
  aged: { top: '#efe0be', mid: '#e3cca0', bot: '#d2b27d', border: '#332012', accent: '#8b5e20' },
  guild: { top: '#ece3cf', mid: '#dfd0b1', bot: '#ccb78e', border: '#272017', accent: '#6d5426' },
  royal: { top: '#f2e6cc', mid: '#e6d3ad', bot: '#d5b982', border: '#2d1c0f', accent: '#a87620' },
  arcane: { top: '#e7dfd8', mid: '#d8ccc4', bot: '#c5b4ac', border: '#241928', accent: '#6f3ec2' },
  crimson: { top: '#efe0ce', mid: '#e2cbb4', bot: '#cfa88e', border: '#3b1514', accent: '#8c2224' },
  charred: { top: '#dfd0b4', mid: '#cbb796', bot: '#b29770', border: '#22170e', accent: '#7c4518' },
} as const;

/**
 * Draws a crisp, arm's-length-readable parchment quest card face with unique variant styling.
 */
export function drawQuestCardTexture(
  quest: QuestDefinition,
  options: { accepted?: boolean; retryRune?: boolean; existingCanvas?: HTMLCanvasElement } = {}
): THREE.CanvasTexture {
  const w = 512;
  const h = 680;
  const canvas = options.existingCanvas ?? document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRandom(
    quest.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 13, 17)
  );
  const pal = PARCHMENT_PALETTES[quest.parchmentVariant ?? 'aged'];

  // Aged parchment base gradient tailored to variant
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, pal.top);
  bg.addColorStop(0.55, pal.mid);
  bg.addColorStop(1, pal.bot);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Soft toasted vignette around edges (stronger on charred variant)
  const edgeAlpha = quest.parchmentVariant === 'charred' ? 0.56 : 0.4;
  const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.24, w / 2, h / 2, h * 0.62);
  vig.addColorStop(0, 'rgba(255, 248, 230, 0)');
  vig.addColorStop(0.75, 'rgba(110, 76, 36, 0.14)');
  vig.addColorStop(1, `rgba(46, 26, 10, ${edgeAlpha})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Subtle paper fibers
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(72, 46, 20, 0.06)' : 'rgba(255, 250, 235, 0.07)';
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 2);
  }

  // Unique subtle geometric watermark in center per attribute
  ctx.save();
  ctx.translate(w / 2, h * 0.47);
  ctx.strokeStyle = 'rgba(72, 44, 18, 0.08)';
  ctx.lineWidth = 3;
  if (quest.attribute === 'strength') {
    ctx.beginPath();
    ctx.moveTo(0, -90);
    ctx.lineTo(75, -35);
    ctx.lineTo(50, 75);
    ctx.lineTo(0, 105);
    ctx.lineTo(-50, 75);
    ctx.lineTo(-75, -35);
    ctx.closePath();
    ctx.stroke();
  } else if (quest.attribute === 'intellect') {
    for (let i = 0; i < 2; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.strokeRect(-65, -65, 130, 130);
    }
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, 82, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 56, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Outer double ink border
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 6;
  ctx.strokeRect(20, 20, w - 40, h - 40);
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(32, 32, w - 64, h - 64);

  // Corner ornamental brackets
  const cLen = 30;
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 4.5;
  const corners = [
    [20, 20, 1, 1],
    [w - 20, 20, -1, 1],
    [20, h - 20, 1, -1],
    [w - 20, h - 20, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * cLen);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * cLen, cy);
    ctx.stroke();
  }

  // Attribute tag bar at top (below brass pin spot)
  const attrColor = ATTRIBUTE_COLORS[quest.attribute];
  ctx.fillStyle = attrColor;
  ctx.fillRect(w / 2 - 122, 66, 244, 42);
  ctx.strokeStyle = '#1b1109';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(w / 2 - 122, 66, 244, 42);

  ctx.fillStyle = '#fff9ee';
  ctx.font = '700 22px "Inter", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ATTRIBUTE_LABELS[quest.attribute].toUpperCase(), w / 2, 88);

  // Quest Title (deep espresso ink for zero lantern washout)
  ctx.fillStyle = '#160d07';
  ctx.font = '700 44px "Cinzel", Georgia, serif';
  ctx.textBaseline = 'top';
  const afterTitleY = wrapCanvasText(ctx, quest.title, w / 2, 138, w - 92, 52);

  // Horizontal divider with accent diamond
  const divY = Math.max(250, afterTitleY + 12);
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(68, divY);
  ctx.lineTo(w / 2 - 20, divY);
  ctx.moveTo(w / 2 + 20, divY);
  ctx.lineTo(w - 68, divY);
  ctx.stroke();

  ctx.fillStyle = pal.accent;
  ctx.beginPath();
  ctx.moveTo(w / 2, divY - 9);
  ctx.lineTo(w / 2 + 11, divY);
  ctx.lineTo(w / 2, divY + 9);
  ctx.lineTo(w / 2 - 11, divY);
  ctx.closePath();
  ctx.fill();

  // Task line (rich crisp ink, readable at arm's length)
  ctx.fillStyle = '#1f130b';
  ctx.font = '600 32px "Inter", "Segoe UI", sans-serif';
  wrapCanvasText(ctx, quest.task, w / 2, divY + 34, w - 90, 44);

  // Reward & Difficulty section at bottom
  ctx.fillStyle = 'rgba(42, 26, 12, 0.12)';
  ctx.fillRect(42, 480, w - 84, 152);
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(42, 480, w - 84, 152);

  // XP reward bold
  ctx.fillStyle = '#5c3404';
  ctx.font = '700 46px "Cinzel", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(`${quest.xp} XP`, w / 2, 496);

  // Customized attribute difficulty pips
  ctx.fillStyle = '#26170c';
  ctx.font = '700 22px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(
    `DIFFICULTY  ${formatDifficultyPips(quest.difficulty, quest.attribute)}`,
    w / 2,
    556
  );

  // Call-to-action footer line
  ctx.fillStyle = '#472c12';
  ctx.font = '700 17px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(
    options.retryRune ? 'OFFLINE — TAP TO RETRY' : 'PINCH OR CLICK TO ACCEPT',
    w / 2,
    596
  );

  // Optional retry rune badge in upper right corner when API unreachable
  if (options.retryRune) {
    ctx.save();
    ctx.translate(w - 72, 86);
    ctx.fillStyle = 'rgba(34, 20, 42, 0.92)';
    ctx.strokeStyle = '#c299ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#f2c96b';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0.4, Math.PI * 1.85);
    ctx.stroke();
    ctx.fillStyle = '#f2c96b';
    ctx.beginPath();
    ctx.moveTo(10, -10);
    ctx.lineTo(18, -2);
    ctx.lineTo(6, -1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Optional red wax ACCEPTED stamp
  if (options.accepted) {
    ctx.save();
    ctx.translate(w / 2, h * 0.56);
    ctx.rotate(-0.26);
    ctx.fillStyle = 'rgba(155, 24, 28, 0.94)';
    ctx.strokeStyle = '#52080a';
    ctx.lineWidth = 6;
    ctx.fillRect(-178, -50, 356, 100);
    ctx.strokeRect(-178, -50, 356, 100);
    ctx.fillStyle = '#fff1d6';
    ctx.font = '700 46px "Cinzel", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ACCEPTED', 0, 2);
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Draws the rising 3D Loot Card face revealed from the Treasure Chest.
 */
export function drawLootCardTexture(item: LootItem): THREE.CanvasTexture {
  const w = 512;
  const h = 360;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#18130f';
  ctx.fillRect(0, 0, w, h);

  // Inner parchment-tinted vellum inset
  ctx.fillStyle = '#231b15';
  ctx.fillRect(16, 16, w - 32, h - 32);

  // Rarity glowing border
  ctx.strokeStyle = item.color;
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.strokeStyle = 'rgba(239, 226, 196, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(26, 26, w - 52, h - 52);

  // Rarity eyebrow
  ctx.fillStyle = item.color;
  ctx.font = '700 20px "Inter", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(`${item.rarity.toUpperCase()}  ·  DOUBLE LOOT`, w / 2, 46);

  // Item Name
  ctx.fillStyle = '#f8ecd0';
  ctx.font = '700 38px "Cinzel", Georgia, serif';
  wrapCanvasText(ctx, item.name, w / 2, 92, w - 76, 44);

  // Stat bonus badge
  ctx.fillStyle = '#312316';
  ctx.fillRect(w / 2 - 140, 174, 280, 54);
  ctx.strokeStyle = item.color;
  ctx.lineWidth = 2;
  ctx.strokeRect(w / 2 - 140, 174, 280, 54);

  ctx.fillStyle = item.color;
  ctx.font = '700 28px "Inter", "Segoe UI", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(`+${item.bonus} ${ATTRIBUTE_LABELS[item.stat]}`, w / 2, 202);

  // Flavor text
  ctx.fillStyle = '#e0cfa9';
  ctx.font = 'italic 26px Georgia, serif';
  ctx.textBaseline = 'top';
  wrapCanvasText(ctx, `"${item.flavor}"`, w / 2, 256, w - 88, 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Draws the brass plaque engraved "THE QUEST BOARD" mounted on the tavern frame.
 */
export function createBrassPlaqueTexture(text = 'ERRANT REALM'): THREE.CanvasTexture {
  const w = 512;
  const h = 112;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#a87828');
  grad.addColorStop(0.5, '#e2b656');
  grad.addColorStop(1, '#8c601c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#3d280b';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  // Corner rivets
  ctx.fillStyle = '#4f340e';
  for (const [rx, ry] of [
    [24, 24],
    [w - 24, 24],
    [24, h - 24],
    [w - 24, h - 24],
  ]) {
    ctx.beginPath();
    ctx.arc(rx, ry, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#261708';
  ctx.font = '700 42px "Cinzel", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export interface CanvasPanelSurface {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  material: THREE.MeshBasicMaterial;
  mesh: THREE.Mesh;
  dispose: () => void;
}

export function createCanvasPanelSurface(
  pixelW: number,
  pixelH: number,
  worldW: number,
  worldH: number,
  maxAniso = 4
): CanvasPanelSurface {
  const canvas = document.createElement('canvas');
  canvas.width = pixelW;
  canvas.height = pixelH;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAniso;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: true,
  });
  const geo = new THREE.PlaneGeometry(worldW, worldH);
  const mesh = new THREE.Mesh(geo, material);
  return {
    canvas,
    ctx,
    texture,
    material,
    mesh,
    dispose: () => {
      geo.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}

export function paintHudCardCanvas(
  surface: CanvasPanelSurface,
  player: PlayerState,
  displayedXp: number,
  streakBonus: StreakBonusStatus,
  options: { levelUp?: boolean; streakTextOverride?: string } = {}
): void {
  const { ctx, canvas } = surface;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Outer card background
  drawRoundedRect(ctx, 10, 10, w - 20, h - 20, 26);
  const bg = ctx.createLinearGradient(0, 10, 0, h - 10);
  bg.addColorStop(0, 'rgba(26, 19, 14, 0.96)');
  bg.addColorStop(1, 'rgba(17, 13, 10, 0.97)');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = options.levelUp ? '#ffdf7e' : '#c9973b';
  ctx.stroke();

  // Subtle inner hairline
  drawRoundedRect(ctx, 22, 22, w - 44, h - 44, 18);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(242, 201, 107, 0.25)';
  ctx.stroke();

  // Header row: Class + Subtitle on left, Level badge on right
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#f8ecd0';
  ctx.font = '700 46px "Cinzel", Georgia, serif';
  ctx.fillText(player.className.toUpperCase(), 48, 42);

  ctx.fillStyle = '#bfa67f';
  ctx.font = '600 20px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(options.levelUp ? 'LEVEL UP!' : 'ERRANT REALM', 48, 96);

  // Brass Level Badge
  drawRoundedRect(ctx, w - 204, 42, 156, 74, 14);
  ctx.fillStyle = options.levelUp ? '#66480f' : '#2e2114';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#e8b954';
  ctx.stroke();
  ctx.fillStyle = '#ffdf86';
  ctx.font = '700 36px "Cinzel", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`LVL ${player.level}`, w - 126, 80);

  // XP Section
  const xpShown = Math.max(0, Math.round(displayedXp));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#cbb896';
  ctx.font = '700 21px "Inter", "Segoe UI", sans-serif';
  ctx.fillText('EXPERIENCE', 48, 144);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#f5e8ca';
  ctx.font = '700 22px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(`${xpShown} / ${player.xpToNext} XP`, w - 48, 143);

  // XP bar track
  const barX = 48;
  const barY = 178;
  const barW = w - 96;
  const barH = 26;
  drawRoundedRect(ctx, barX, barY, barW, barH, 10);
  ctx.fillStyle = '#2d2118';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#634824';
  ctx.stroke();

  const xpRatio = Math.max(0.02, Math.min(1, xpShown / Math.max(1, player.xpToNext)));
  drawRoundedRect(ctx, barX + 3, barY + 3, (barW - 6) * xpRatio, barH - 6, 8);
  const xpGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
  xpGrad.addColorStop(0, '#c47b27');
  xpGrad.addColorStop(1, '#f7cf6c');
  ctx.fillStyle = xpGrad;
  ctx.fill();

  // Streak Flame Band
  const stY = 224;
  drawRoundedRect(ctx, 48, stY, w - 96, 88, 14);
  ctx.fillStyle = 'rgba(224, 98, 45, 0.19)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#e0622d';
  ctx.stroke();

  // Vector Flame Icon
  ctx.save();
  ctx.translate(82, stY + 28);
  ctx.fillStyle = '#ff923f';
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.quadraticCurveTo(16, 4, 10, 18);
  ctx.quadraticCurveTo(0, 26, -10, 18);
  ctx.quadraticCurveTo(-16, 4, 0, -14);
  ctx.fill();
  ctx.fillStyle = '#ffe082';
  ctx.beginPath();
  ctx.moveTo(0, -4);
  ctx.quadraticCurveTo(7, 8, 4, 15);
  ctx.quadraticCurveTo(0, 19, -4, 15);
  ctx.quadraticCurveTo(-7, 8, 0, -4);
  ctx.fill();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffab6b';
  ctx.font = '700 24px "Inter", "Segoe UI", sans-serif';
  ctx.fillText('STREAK FLAME', 108, stY + 30);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffc578';
  ctx.font = '700 26px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(`${player.streakDays} DAYS`, w - 70, stY + 30);

  ctx.textAlign = 'center';
  ctx.fillStyle = streakBonus.eligible ? '#ffe082' : '#c0ab89';
  ctx.font = '700 20px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(
    options.streakTextOverride ??
      (streakBonus.eligible
        ? `${streakBonus.multiplier}x EMBER BONUS READY`
        : 'EMBER BONUS CLAIMED TODAY'),
    w / 2,
    stY + 64
  );

  // 3 Attribute tiles
  const stats: Array<{ label: string; val: number; border: string; text: string }> = [
    { label: 'STRENGTH', val: player.attributes.strength, border: '#b35224', text: '#ff9657' },
    { label: 'INTELLECT', val: player.attributes.intellect, border: '#7b4ad1', text: '#c59cff' },
    { label: 'CHARISMA', val: player.attributes.charisma, border: '#b38632', text: '#f7d57c' },
  ];
  const gap = 18;
  const tileW = (w - 96 - gap * 2) / 3;
  const tileY = 332;
  const tileH = 120;

  stats.forEach((st, i) => {
    const tx = 48 + i * (tileW + gap);
    drawRoundedRect(ctx, tx, tileY, tileW, tileH, 14);
    ctx.fillStyle = 'rgba(40, 30, 22, 0.94)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = st.border;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#cab896';
    ctx.font = '700 18px "Inter", "Segoe UI", sans-serif';
    ctx.fillText(st.label, tx + tileW / 2, tileY + 18);

    ctx.fillStyle = st.text;
    ctx.font = '700 50px "Cinzel", Georgia, serif';
    ctx.fillText(String(st.val), tx + tileW / 2, tileY + 46);
  });

  surface.texture.needsUpdate = true;
}

export function paintEventBannerCanvas(
  surface: CanvasPanelSurface,
  text: string,
  borderHex = '#e6b850'
): void {
  const { ctx, canvas } = surface;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  drawRoundedRect(ctx, 10, 10, w - 20, h - 20, 20);
  const bg = ctx.createLinearGradient(0, 10, 0, h - 10);
  bg.addColorStop(0, 'rgba(34, 24, 14, 0.96)');
  bg.addColorStop(1, 'rgba(20, 14, 9, 0.97)');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = borderHex;
  ctx.stroke();

  // Inner gold hairline & diamond accents
  drawRoundedRect(ctx, 20, 20, w - 40, h - 40, 14);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(247, 214, 130, 0.35)';
  ctx.stroke();

  const drawDiamond = (cx: number, cy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = borderHex;
    ctx.fillRect(-7, -7, 14, 14);
    ctx.restore();
  };
  drawDiamond(48, h / 2);
  drawDiamond(w - 48, h / 2);

  ctx.fillStyle = '#ffebb0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let fontSize = 34;
  ctx.font = `700 ${fontSize}px "Cinzel", Georgia, serif`;
  while (fontSize > 22 && ctx.measureText(text).width > w - 140) {
    fontSize -= 2;
    ctx.font = `700 ${fontSize}px "Cinzel", Georgia, serif`;
  }
  ctx.fillText(text, w / 2, h / 2 + 2);

  surface.texture.needsUpdate = true;
}

export function paintSpeechBubbleCanvas(
  surface: CanvasPanelSurface,
  line: string,
  accentHex = '#9b5cff'
): void {
  const { ctx, canvas } = surface;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const bodyH = h - 32;
  drawRoundedRect(ctx, 12, 12, w - 24, bodyH - 12, 24);
  const bg = ctx.createLinearGradient(0, 12, 0, bodyH);
  bg.addColorStop(0, 'rgba(28, 21, 32, 0.96)');
  bg.addColorStop(1, 'rgba(18, 13, 21, 0.97)');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  // Speech pointer notch pointing toward Garrick
  ctx.beginPath();
  ctx.moveTo(w / 2 - 20, bodyH - 2);
  ctx.lineTo(w / 2, h - 6);
  ctx.lineTo(w / 2 + 20, bodyH - 2);
  ctx.closePath();
  ctx.fillStyle = 'rgba(18, 13, 21, 0.97)';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = accentHex;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 20, bodyH);
  ctx.lineTo(w / 2, h - 6);
  ctx.lineTo(w / 2 + 20, bodyH);
  ctx.stroke();

  // Eyebrow header safely inside padding
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#d3b2ff';
  ctx.font = '700 22px "Inter", "Segoe UI", sans-serif';
  ctx.fillText('GARRICK  ·  TAVERN KEEPER', w / 2, 34);

  // Subtle divider
  ctx.strokeStyle = 'rgba(196, 155, 255, 0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(64, 68);
  ctx.lineTo(w - 64, 68);
  ctx.stroke();

  // Wrapped line text
  ctx.fillStyle = '#f6ebd2';
  ctx.font = '600 32px "Inter", "Segoe UI", sans-serif';
  wrapCanvasText(ctx, line, w / 2, 92, w - 88, 42);

  surface.texture.needsUpdate = true;
}

export function paintBossHpCanvas(
  surface: CanvasPanelSurface,
  title: string,
  hp: number,
  maxHp: number
): void {
  const { ctx, canvas } = surface;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  drawRoundedRect(ctx, 8, 8, w - 16, h - 16, 18);
  ctx.fillStyle = 'rgba(22, 15, 9, 0.95)';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#f2c96b';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#f9dc8b';
  ctx.font = '700 24px "Cinzel", Georgia, serif';
  ctx.fillText(title, w / 2, 22);

  const bx = 30;
  const by = 60;
  const bw = w - 60;
  const bh = 28;
  drawRoundedRect(ctx, bx, by, bw, bh, 9);
  ctx.fillStyle = '#2d1f14';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#75531a';
  ctx.stroke();

  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  if (ratio > 0) {
    drawRoundedRect(ctx, bx + 3, by + 3, Math.max(12, (bw - 6) * ratio), bh - 6, 7);
    const fill = ctx.createLinearGradient(bx, by, bx + bw, by);
    fill.addColorStop(0, '#c46a10');
    fill.addColorStop(0.55, '#f2b738');
    fill.addColorStop(1, '#ffea8a');
    ctx.fillStyle = fill;
    ctx.fill();
  }

  ctx.fillStyle = '#fff3d1';
  ctx.font = '700 22px "Inter", "Segoe UI", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(`${Math.max(0, Math.round(hp))} / ${maxHp} HP`, w / 2, 98);

  surface.texture.needsUpdate = true;
}


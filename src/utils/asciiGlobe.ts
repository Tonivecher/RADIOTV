import { AsciiChannelProfile } from '../constants/ascii';
import {
  DancerArchetype,
  DancerId,
  GlobeDancerPalette,
  renderAsciiGlobeDancer,
  triggerGlobeDancerFlourish,
} from './asciiGlobeDancer';

const MAP_WIDTH = 96;
const MAP_HEIGHT = 48;

// 96x48 equirectangular world map (lon -180..+180, lat +90..-90).
// '~' ocean, '.' coastal shallows, '#' forest/plains, '^' mountains/plateaus, '*' polar ice.
const WORLD_MAP_ROWS: readonly string[] = [
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~**~~~~~~*~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~*****~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~***~~~~~~~~~~~~~~********~~~~~~~**~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~*****~*****~~~~~~~~~~~*********~~~~~~~*****~~~~~~~~***********~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~***************~~~~~~~***********~~~~~~********~~~********************~~~~~~~~~~~~~~~~~~~',
  '~~~~~******************~~~~~**********~~~~~~~~~****************************^***~~~~~~~~~~~~~~~~~',
  '~~~~.###################~~~.#########~~~~~~~.##^############################^^^##.~~~~~~~~~~~~~~',
  '~~~.##^^################~.#####..###~~~~~~..###^^^#########################^^^^###.~~~~~~~~~~~~~',
  '~~~.###^^################~######~~~~~~~~~~.####^^^^###########################^^###~~~~~~~~~~~~~',
  '~~~~.###^^###############~~#####~~~~~~~~~~.####^^^############################^^^##.~~~~~~~~~~~~',
  '~~~~~.###^^###############~####~~~~~~~~~~~.####^^^#####################^######^^###~~~~~~~~~~~~~',
  '~~~~~~.###^^##############~##~~~~~~~~~~~~~.######^##########^^^#######^^^#########.~~~~##~~~~~~~',
  '~~~~~~~.###^^#############~~~~~~~~~~~~~~~~.################^^^^^######^^^########~~~~~.###~~~~~~',
  '~~~~~~~~.###^^###########~~~~~~~~~~~~~~~~~~.#####~#########^^^^^^#####^^^#######~~~~~~.##~~~~~~~',
  '~~~~~~~~~.###^^#########.~~~~~~~~~~~~~~~~~~~####~~~########^^^^^^^######^^#####~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~.####^#######.~~~~~~~~~~~~~~~~~~~~~###~~~.#######^^^^^^^######^#####~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~.####^#####.~~~~~~~~~~~~~~~~~~~~~~.~..~~.########^^^^^^#####^#####~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~.####^###.~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~..#####.######^#####^###~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~.######~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~.#######.#####^^####.###~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~.####~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~.#########~####^^###~~.#~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~.###~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~.###########~####^##.~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~.###~~~~~~~~~~~~~~~~~~~~~~~~~~~~~.############~~###^#.~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~.###.~~~~~~~~~~~~~~~~~~~~~~~~~~~.############~~.##^.~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~.####.~~~~~~~~~~~~~~~~~~~~~~~~~.#######^####~~~.##~~~~~..~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~..###~~~~~~~~~~~~~~~~~~~~~~~~~~.######^^##.~~~~~~~~~~.##.###.~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~.###.~~~~~~~~~~~~~~~~~~~~~~~~~~.#####^^##~~~~~~~~~~~.###~##~.###~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~.#####~~~~~~~~~~~~~~~~~~~~~~~~~~.####^^##~~~~~~~~~~~~~~~~~..~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~.#######.~~~~~~~~~~~~~~~~~~~~~~~~~.####^^#.~~~~~~~~~~~~~~~~~~~~~~~~.####~~~~~',
  '~~~~~~~~~~~~~~~~~~.#########~~~~~~~~~~~~~~~~~~~~~~~~~~.###^^#.~~~~~~~~~~~~~~~~~~~~~~~.#######.~~',
  '~~~~~~~~~~~~~~~~~~.###^^#####.~~~~~~~~~~~~~~~~~~~~~~~~~.##^^#~~~~~~~~~~~~~~~~~~~~~~~.#########.~',
  '~~~~~~~~~~~~~~~~~~.###^^#####~~~~~~~~~~~~~~~~~~~~~~~~~~.##^#.~~#~~~~~~~~~~~~~~~~~~~~.#########~~',
  '~~~~~~~~~~~~~~~~~~~.##^^#####~~~~~~~~~~~~~~~~~~~~~~~~~~~.##^.~~#~~~~~~~~~~~~~~~~~~~~.##^^^####.~',
  '~~~~~~~~~~~~~~~~~~~.##^^####.~~~~~~~~~~~~~~~~~~~~~~~~~~~.###~~~~~~~~~~~~~~~~~~~~~~~~~.####^###.~',
  '~~~~~~~~~~~~~~~~~~~~.##^####~~~~~~~~~~~~~~~~~~~~~~~~~~~~~.#~~~~~~~~~~~~~~~~~~~~~~~~~~~.###.###~~',
  '~~~~~~~~~~~~~~~~~~~~.##^###.~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~.~..~##~~',
  '~~~~~~~~~~~~~~~~~~~~.##^^#.~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~#~~~',
  '~~~~~~~~~~~~~~~~~~~~~.#^#.~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~.#^#.~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~.##~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~#~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~******~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~********************************************~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~*******************************************************************~~~~~~~~~~~~~~~',
  '************************************************************************************************',
];

const enum TerrainCode {
  Ocean = 0,
  Shallows = 1,
  Land = 2,
  Highland = 3,
  Ice = 4,
}

const TERRAIN_GRID = new Uint8Array(MAP_WIDTH * MAP_HEIGHT);

for (let y = 0; y < MAP_HEIGHT; y++) {
  const row = (WORLD_MAP_ROWS[y] || '').padEnd(MAP_WIDTH, '~');
  for (let x = 0; x < MAP_WIDTH; x++) {
    const ch = row[x];
    let code = TerrainCode.Ocean;
    if (ch === '.') code = TerrainCode.Shallows;
    else if (ch === '#') code = TerrainCode.Land;
    else if (ch === '^') code = TerrainCode.Highland;
    else if (ch === '*') code = TerrainCode.Ice;
    TERRAIN_GRID[y * MAP_WIDTH + x] = code;
  }
}

type Rgb = [number, number, number];

interface GlobePalette {
  oceanDeep: Rgb;
  oceanLit: Rgb;
  shallows: Rgb;
  forest: Rgb;
  savanna: Rgb;
  highland: Rgb;
  clouds: Rgb;
  cityLight: Rgb;
  atmosphere: Rgb;
  shadowTint: Rgb;
}

interface GlobePaletteQuad {
  earthA: GlobePalette;
  earthB: GlobePalette;
  saturn: GlobePalette;
  disco: GlobePalette;
}

// Channel-native 4-world palettes: 2 Earth globes + Ringed Saturn + Mirror Disco Ball,
// all drawn from each tab's theme harmony so transitions crossfade seamlessly.
// Main (`dusk`): Warm Amber + Mist Sage + Golden Honey Saturn + Champagne Silver Disco Ball
const PALETTE_QUAD_MAIN: GlobePaletteQuad = {
  earthA: {
    oceanDeep: [48, 30, 18],
    oceanLit: [158, 102, 54],
    shallows: [212, 158, 98],
    forest: [176, 118, 66],
    savanna: [222, 174, 114],
    highland: [232, 185, 138],
    clouds: [232, 220, 200],
    cityLight: [232, 204, 132],
    atmosphere: [232, 185, 138],
    shadowTint: [26, 20, 16],
  },
  earthB: {
    oceanDeep: [26, 40, 32],
    oceanLit: [78, 118, 90],
    shallows: [148, 180, 142],
    forest: [110, 148, 108],
    savanna: [174, 198, 154],
    highland: [194, 210, 181],
    clouds: [226, 228, 212],
    cityLight: [232, 196, 142],
    atmosphere: [194, 210, 181],
    shadowTint: [20, 26, 21],
  },
  saturn: {
    oceanDeep: [72, 46, 24],
    oceanLit: [188, 132, 68],
    shallows: [226, 186, 124],
    forest: [146, 94, 48],
    savanna: [216, 162, 96],
    highland: [232, 206, 152],
    clouds: [232, 222, 198],
    cityLight: [232, 216, 146],
    atmosphere: [232, 196, 126],
    shadowTint: [34, 22, 14],
  },
  disco: {
    oceanDeep: [42, 46, 54],
    oceanLit: [146, 158, 174],
    shallows: [214, 208, 194],
    forest: [110, 122, 140],
    savanna: [196, 202, 212],
    highland: [228, 224, 214],
    clouds: [232, 232, 228],
    cityLight: [232, 214, 164],
    atmosphere: [218, 214, 204],
    shadowTint: [22, 24, 30],
  },
};

// Deep (`deep`): Ruby Coral + Warm Copper Peach + Rose-Gold Saturn + Pearl-Ruby Disco Ball
const PALETTE_QUAD_DEEP: GlobePaletteQuad = {
  earthA: {
    oceanDeep: [56, 16, 24],
    oceanLit: [164, 54, 62],
    shallows: [220, 118, 110],
    forest: [142, 62, 66],
    savanna: [206, 112, 104],
    highland: [232, 137, 128],
    clouds: [232, 210, 204],
    cityLight: [232, 192, 158],
    atmosphere: [232, 137, 128],
    shadowTint: [24, 10, 13],
  },
  earthB: {
    oceanDeep: [56, 30, 18],
    oceanLit: [166, 104, 66],
    shallows: [218, 158, 114],
    forest: [152, 98, 68],
    savanna: [212, 156, 112],
    highland: [232, 190, 154],
    clouds: [232, 218, 204],
    cityLight: [232, 137, 128],
    atmosphere: [232, 190, 154],
    shadowTint: [28, 15, 11],
  },
  saturn: {
    oceanDeep: [66, 24, 34],
    oceanLit: [188, 96, 92],
    shallows: [230, 168, 146],
    forest: [148, 68, 72],
    savanna: [218, 138, 120],
    highland: [232, 186, 166],
    clouds: [232, 216, 206],
    cityLight: [232, 204, 156],
    atmosphere: [232, 164, 144],
    shadowTint: [30, 12, 16],
  },
  disco: {
    oceanDeep: [48, 28, 36],
    oceanLit: [164, 116, 128],
    shallows: [224, 184, 186],
    forest: [126, 86, 98],
    savanna: [208, 166, 174],
    highland: [232, 206, 208],
    clouds: [232, 224, 226],
    cityLight: [232, 162, 148],
    atmosphere: [228, 184, 186],
    shadowTint: [26, 14, 18],
  },
};

// DeepTech (`afterglow`): Night Amethyst + Dusk Sunset Gold + Cosmic Cyan-Violet Saturn + Chrome-Lavender Disco Ball
const PALETTE_QUAD_DEEPTECH: GlobePaletteQuad = {
  earthA: {
    oceanDeep: [32, 22, 64],
    oceanLit: [104, 82, 178],
    shallows: [158, 134, 220],
    forest: [118, 92, 188],
    savanna: [168, 146, 228],
    highland: [189, 168, 232],
    clouds: [222, 214, 232],
    cityLight: [232, 194, 158],
    atmosphere: [189, 168, 232],
    shadowTint: [20, 16, 29],
  },
  earthB: {
    oceanDeep: [48, 28, 34],
    oceanLit: [154, 106, 76],
    shallows: [214, 166, 126],
    forest: [138, 94, 84],
    savanna: [206, 160, 124],
    highland: [232, 194, 158],
    clouds: [230, 218, 212],
    cityLight: [189, 168, 232],
    atmosphere: [232, 194, 158],
    shadowTint: [24, 18, 24],
  },
  saturn: {
    oceanDeep: [26, 40, 68],
    oceanLit: [88, 132, 194],
    shallows: [156, 186, 228],
    forest: [94, 104, 174],
    savanna: [164, 156, 224],
    highland: [198, 206, 232],
    clouds: [224, 228, 232],
    cityLight: [228, 196, 232],
    atmosphere: [154, 188, 232],
    shadowTint: [16, 20, 34],
  },
  disco: {
    oceanDeep: [38, 34, 62],
    oceanLit: [142, 134, 192],
    shallows: [204, 198, 228],
    forest: [112, 106, 162],
    savanna: [186, 180, 222],
    highland: [222, 218, 232],
    clouds: [232, 230, 232],
    cityLight: [232, 206, 178],
    atmosphere: [204, 192, 232],
    shadowTint: [20, 18, 32],
  },
};

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function parseHexRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const parsed = Number.parseInt(clean, 16);
  if (!Number.isFinite(parsed)) return [231, 187, 148];
  return [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255];
}

function clonePalette(p: GlobePalette): GlobePalette {
  return {
    oceanDeep: [...p.oceanDeep],
    oceanLit: [...p.oceanLit],
    shallows: [...p.shallows],
    forest: [...p.forest],
    savanna: [...p.savanna],
    highland: [...p.highland],
    clouds: [...p.clouds],
    cityLight: [...p.cityLight],
    atmosphere: [...p.atmosphere],
    shadowTint: [...p.shadowTint],
  };
}

function interpolatePalette(a: GlobePalette, b: GlobePalette, t: number): GlobePalette {
  return {
    oceanDeep: lerpRgb(a.oceanDeep, b.oceanDeep, t),
    oceanLit: lerpRgb(a.oceanLit, b.oceanLit, t),
    shallows: lerpRgb(a.shallows, b.shallows, t),
    forest: lerpRgb(a.forest, b.forest, t),
    savanna: lerpRgb(a.savanna, b.savanna, t),
    highland: lerpRgb(a.highland, b.highland, t),
    clouds: lerpRgb(a.clouds, b.clouds, t),
    cityLight: lerpRgb(a.cityLight, b.cityLight, t),
    atmosphere: lerpRgb(a.atmosphere, b.atmosphere, t),
    shadowTint: lerpRgb(a.shadowTint, b.shadowTint, t),
  };
}

function resolveTargetPaletteQuad(profile: AsciiChannelProfile): GlobePaletteQuad {
  const [tr, tg, tb] = parseHexRgb(profile.tintHex);
  const distMain = Math.hypot(tr - 231, tg - 187, tb - 148);
  const distDeep = Math.hypot(tr - 200, tg - 72, tb - 82);
  const distTech = Math.hypot(tr - 132, tg - 104, tb - 214);

  // Smooth inverse-distance blending across all 3 channel worlds so transitions never snap
  const wMain = 1 / Math.max(8, distMain * distMain);
  const wDeep = 1 / Math.max(8, distDeep * distDeep);
  const wTech = 1 / Math.max(8, distTech * distTech);
  const wSum = wMain + wDeep + wTech;

  const nMain = wMain / wSum;
  const nDeep = wDeep / wSum;
  const nTech = wTech / wSum;

  const blendOne = (m: GlobePalette, d: GlobePalette, k: GlobePalette): GlobePalette => {
    const dtSum = nDeep + nTech;
    if (dtSum < 0.001) return m;
    const dtMix = interpolatePalette(d, k, nTech / dtSum);
    return interpolatePalette(m, dtMix, clamp01(1 - nMain));
  };

  return {
    earthA: blendOne(
      PALETTE_QUAD_MAIN.earthA,
      PALETTE_QUAD_DEEP.earthA,
      PALETTE_QUAD_DEEPTECH.earthA
    ),
    earthB: blendOne(
      PALETTE_QUAD_MAIN.earthB,
      PALETTE_QUAD_DEEP.earthB,
      PALETTE_QUAD_DEEPTECH.earthB
    ),
    saturn: blendOne(
      PALETTE_QUAD_MAIN.saturn,
      PALETTE_QUAD_DEEP.saturn,
      PALETTE_QUAD_DEEPTECH.saturn
    ),
    disco: blendOne(
      PALETTE_QUAD_MAIN.disco,
      PALETTE_QUAD_DEEP.disco,
      PALETTE_QUAD_DEEPTECH.disco
    ),
  };
}

function sampleTerrain(latRad: number, lonRad: number): TerrainCode {
  const rippleLon = lonRad + Math.sin(latRad * 9) * 0.026;
  const rippleLat = latRad + Math.cos(lonRad * 11) * 0.02;
  const u = ((rippleLon / (Math.PI * 2) + 0.5) % 1 + 1) % 1;
  const v = clamp01(0.5 - rippleLat / Math.PI);
  const gx = Math.min(MAP_WIDTH - 1, Math.floor(u * MAP_WIDTH));
  const gy = Math.min(MAP_HEIGHT - 1, Math.floor(v * MAP_HEIGHT));
  return TERRAIN_GRID[gy * MAP_WIDTH + gx] as TerrainCode;
}

function sampleCloudSwirl(latRad: number, lonRad: number): number {
  const cycloneA =
    Math.sin(lonRad * 2.7 + Math.sin(latRad * 4.2) * 2.1) *
    Math.cos(latRad * 4.8 - Math.cos(lonRad * 2.3) * 1.4);
  const cycloneB = Math.sin(lonRad * 6.1 + latRad * 3.6) * 0.34;
  return cycloneA * 0.72 + cycloneB;
}

export interface AsciiGlobeRenderOptions {
  width: number;
  height: number;
  overscanTopPx?: number;
  timeSec: number;
  profile: AsciiChannelProfile;
  pixels: Uint8ClampedArray;
  sampleCols: number;
  sampleRows: number;
  scale: number;
  animate: boolean;
  glitchStrength?: number;
  audioLevel?: number;
  pointerX?: number;
  pointerY?: number;
}

const AXIAL_TILT_RAD = (23.4 * Math.PI) / 180;
const COS_TILT = Math.cos(AXIAL_TILT_RAD);
const SIN_TILT = Math.sin(AXIAL_TILT_RAD);
const PITCH_RAD = 0.2;
const COS_PITCH = Math.cos(PITCH_RAD);
const SIN_PITCH = Math.sin(PITCH_RAD);

// Matches upper-left sunset light source.
const LIGHT_X = -0.58;
const LIGHT_Y = 0.42;
const LIGHT_Z = 0.7;

interface StarSpec {
  u: number;
  v: number;
  glyph: string;
  phase: number;
}

const COSMOS_STARS: readonly StarSpec[] = Array.from({ length: 44 }, (_, i) => {
  const s1 = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  const s2 = Math.sin(i * 39.3468 + 11.135) * 24634.6345;
  const r1 = s1 - Math.floor(s1);
  const r2 = s2 - Math.floor(s2);
  const glyphs = ['·', '+', '*', '·', ':'];
  return {
    u: 0.12 + r1 * 0.76,
    v: 0.04 + r2 * 0.3,
    glyph: glyphs[i % glyphs.length],
    phase: i * 0.9,
  };
});

const rgbaCache = new Map<number, string>();
const MAX_CHANNEL_BRIGHTNESS = 232;

function cachedRgba(r: number, g: number, b: number, a = 1): string {
  const rq = Math.max(0, Math.min(MAX_CHANNEL_BRIGHTNESS, Math.round(r / 4) * 4));
  const gq = Math.max(0, Math.min(MAX_CHANNEL_BRIGHTNESS, Math.round(g / 4) * 4));
  const bq = Math.max(0, Math.min(MAX_CHANNEL_BRIGHTNESS, Math.round(b / 4) * 4));
  const aq = Math.max(0, Math.min(31, Math.round(clamp01(a) * 31)));
  const key = (rq << 21) | (gq << 13) | (bq << 5) | aq;
  let str = rgbaCache.get(key);
  if (!str) {
    str =
      aq >= 31
        ? `rgb(${rq},${gq},${bq})`
        : `rgba(${rq},${gq},${bq},${(aq / 31).toFixed(2)})`;
    if (rgbaCache.size > 6144) rgbaCache.clear();
    rgbaCache.set(key, str);
  }
  return str;
}

// ─────────────── 4 Floating Cosmic Party Globes: Earth x2, Ringed Saturn & Mirror Disco Ball ───────────────

type GlobeDriftMode = 'levitate' | 'wander' | 'glide' | 'flung' | 'rendezvous' | 'orbitLoop';
type GlobeKind = 'earth' | 'saturn' | 'disco';

interface GlobeBody {
  id: DancerId;
  kind: GlobeKind;
  archetype: DancerArchetype;
  u: number;
  v: number;
  vu: number;
  vv: number;
  targetU: number;
  targetV: number;
  curlSign: number;
  mode: GlobeDriftMode;
  nextDecisionSec: number;
  partnerId: -1 | DancerId;
  partnerSide: -1 | 1;
  rendezvousCooldownUntil: number;
  rendezvousGreeted: boolean;
  loopPhase: number;
  loopDir: -1 | 1;
  spinAngle: number;
  spinSpeed: number;
  baseSpin: number;
  breathPhase: number;
  radiusScale: number;
  isDragging: boolean;
  isHovered: boolean;
  dragTargetU: number;
  dragTargetV: number;
  personalOrbitPauseUntil: number;
  personalOrbitWeight: number;
  collisionGlow: number;
  screenCx: number;
  screenCy: number;
  screenRadius: number;
  palette: GlobePalette;
}

const GLOBE_INITIAL_SPECS: readonly {
  kind: GlobeKind;
  archetype: DancerArchetype;
  u: number;
  v: number;
  vu: number;
  vv: number;
  targetU: number;
  targetV: number;
  curlSign: number;
  spinAngle: number;
  baseSpin: number;
  breathPhase: number;
  radiusScale: number;
  initialPalette: () => GlobePalette;
}[] = [
  // 0: Primary Earth globe (right inner wing) + Male DJ dancer
  {
    kind: 'earth',
    archetype: 'male',
    u: 0.72,
    v: 0.53,
    vu: -0.005,
    vv: 0.004,
    targetU: 0.73,
    targetV: 0.51,
    curlSign: 1,
    spinAngle: 1.1,
    baseSpin: 0.32,
    breathPhase: 0,
    radiusScale: 0.96,
    initialPalette: () => clonePalette(PALETTE_QUAD_MAIN.earthA),
  },
  // 1: Secondary Earth globe (left inner wing) + Female skirt/ponytail dancer
  {
    kind: 'earth',
    archetype: 'female',
    u: 0.28,
    v: 0.53,
    vu: 0.005,
    vv: -0.004,
    targetU: 0.27,
    targetV: 0.51,
    curlSign: -1,
    spinAngle: 3.9,
    baseSpin: -0.28,
    breathPhase: Math.PI * 0.65,
    radiusScale: 0.95,
    initialPalette: () => clonePalette(PALETTE_QUAD_MAIN.earthB),
  },
  // 2: Ringed Saturn (right outer wing) + Funk Afro & Visor dancer
  {
    kind: 'saturn',
    archetype: 'funk',
    u: 0.88,
    v: 0.44,
    vu: -0.004,
    vv: 0.005,
    targetU: 0.88,
    targetV: 0.45,
    curlSign: -1,
    spinAngle: 2.2,
    baseSpin: 0.24,
    breathPhase: Math.PI * 1.25,
    radiusScale: 0.86,
    initialPalette: () => clonePalette(PALETTE_QUAD_MAIN.saturn),
  },
  // 3: Mirror Disco Ball (left outer wing) + Rave Twin-Buns dancer
  {
    kind: 'disco',
    archetype: 'rave',
    u: 0.12,
    v: 0.44,
    vu: 0.004,
    vv: -0.005,
    targetU: 0.12,
    targetV: 0.45,
    curlSign: 1,
    spinAngle: 0.4,
    baseSpin: -0.44,
    breathPhase: Math.PI * 1.8,
    radiusScale: 0.86,
    initialPalette: () => clonePalette(PALETTE_QUAD_MAIN.disco),
  },
];

function createGlobeBody(id: DancerId): GlobeBody {
  const s = GLOBE_INITIAL_SPECS[id];
  return {
    id,
    kind: s.kind,
    archetype: s.archetype,
    u: s.u,
    v: s.v,
    vu: s.vu,
    vv: s.vv,
    targetU: s.targetU,
    targetV: s.targetV,
    curlSign: s.curlSign,
    mode: 'wander',
    nextDecisionSec: 1.8 + id * 0.9,
    partnerId: -1,
    partnerSide: id % 2 === 0 ? 1 : -1,
    rendezvousCooldownUntil: 0,
    rendezvousGreeted: false,
    loopPhase: id * (Math.PI * 0.5),
    loopDir: id % 2 === 0 ? 1 : -1,
    spinAngle: s.spinAngle,
    spinSpeed: s.baseSpin,
    baseSpin: s.baseSpin,
    breathPhase: s.breathPhase,
    radiusScale: s.radiusScale,
    isDragging: false,
    isHovered: false,
    dragTargetU: s.u,
    dragTargetV: s.v,
    personalOrbitPauseUntil: 0,
    personalOrbitWeight: 1,
    collisionGlow: 0,
    screenCx: 0,
    screenCy: 0,
    screenRadius: 56,
    palette: s.initialPalette(),
  };
}

const ORBIT_INTERVAL_MIN_SEC = 400;
const ORBIT_INTERVAL_MAX_SEC = 600;
const ORBIT_DURATION_SEC = 60;
const ORBIT_TRANSITION_SEC = 3.8;

const worldState = {
  globes: [
    createGlobeBody(0),
    createGlobeBody(1),
    createGlobeBody(2),
    createGlobeBody(3),
  ] as [GlobeBody, GlobeBody, GlobeBody, GlobeBody],
  lastStepSec: 0,
  viewportW: 1440,
  viewportH: 900,
  overscanPx: 44,
  activeDragId: -1 as -1 | DancerId,
  pointerId: -1,
  downClientX: 0,
  downClientY: 0,
  downTimeMs: 0,
  lastMoveMs: 0,
  // Periodic title-orbit choreography (every 400–600s for 60s)
  orbitInitialized: false,
  nextOrbitStartSec: 460,
  orbitEndSec: 0,
  orbitRawBlend: 0,
  orbitAngle: 0,
  // Cached smooth title anchor so orbit wraps around "ToniVecherRadio" without per-frame DOM reads
  lastTitleMeasureMs: 0,
  titleTargetU: 0.5,
  titleTargetV: 0.27,
  titleTargetRxU: 0.2,
  titleTargetRyV: 0.14,
  titleU: 0.5,
  titleV: 0.27,
  titleRxU: 0.2,
  titleRyV: 0.14,
  // Cached screen-space obstacles for the central 3D turntable
  lastDancerMeasureMs: 0,
  dancerObstacles: [] as Array<{ u: number; v: number; radiusPx: number }>,
  // Screensaver freedom state (0 = standard UI, 1 = full-screen roam above/below/around turntable)
  screensaverActive: false,
  screensaverBlend: 0,
  lastScreensaverPollMs: 0,
};

export function setGlobeScreensaverMode(active: boolean): void {
  if (worldState.screensaverActive === active) return;
  worldState.screensaverActive = active;
  if (active) {
    // Prompt globes to smoothly wake out of stationary levitation and explore the full stage
    const soon = worldState.lastStepSec + 0.6;
    for (let i = 0; i < worldState.globes.length; i++) {
      const g = worldState.globes[i];
      if (!g.isDragging && g.mode !== 'flung') {
        g.nextDecisionSec = Math.min(g.nextDecisionSec, soon + i * 0.55);
      }
    }
  }
}

function syncScreensaverState(): void {
  const nowMs = performance.now();
  if (nowMs - worldState.lastScreensaverPollMs < 260) return;
  worldState.lastScreensaverPollMs = nowMs;
  if (typeof document !== 'undefined') {
    const domActive = Boolean(document.querySelector('.spatial-root[data-screensaver="true"]'));
    if (domActive !== worldState.screensaverActive) {
      setGlobeScreensaverMode(domActive);
    }
  }
}

function isBoyDancer(ball: GlobeBody): boolean {
  return ball.archetype === 'male' || ball.archetype === 'funk';
}

function getOppositeSexGlobes(ball: GlobeBody): GlobeBody[] {
  const wantBoy = !isBoyDancer(ball);
  return worldState.globes.filter((g) => g.id !== ball.id && isBoyDancer(g) === wantBoy);
}

function getRingPadPx(ball: GlobeBody): number {
  return ball.kind === 'saturn' ? ball.screenRadius * 0.44 : 0;
}

function randomOrbitWaitSec(): number {
  return ORBIT_INTERVAL_MIN_SEC + Math.random() * (ORBIT_INTERVAL_MAX_SEC - ORBIT_INTERVAL_MIN_SEC);
}

function isInteractiveUiElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'button, a, input, textarea, select, label, [role="slider"], [role="button"], [role="radio"], [role="tab"], .island-header-shell, .floating-mini-dock, .auth-modal, .moscow-intro'
    )
  );
}

function getGlobeMinV(ball: GlobeBody, viewportH: number): number {
  const vh = Math.max(320, viewportH);
  // In standard mode, keep full-height ASCII dancers below the top header bar.
  // In screensaver mode, the header disappears so dancers can soar right across the top above the turntable!
  const normalMinV = Math.min(0.47, Math.max(0.35, (ball.screenRadius * 3.45 + 86) / vh));
  const freeMinV = Math.min(0.31, Math.max(0.17, (ball.screenRadius * 2.75 + 16) / vh));
  return lerp(normalMinV, freeMinV, worldState.screensaverBlend);
}

function getGlobeMaxV(ball: GlobeBody, viewportH: number): number {
  const vh = Math.max(320, viewportH);
  // In screensaver mode, bottom chrome disappears leaving only the slim live waveform near the bottom edge
  const normalMaxV = 0.58;
  const freeMaxV = Math.max(0.66, Math.min(0.79, 1 - (ball.screenRadius + 128) / vh));
  return lerp(normalMaxV, freeMaxV, worldState.screensaverBlend);
}

function deriveDancerPalette(p: GlobePalette, archetype: DancerArchetype): GlobeDancerPalette {
  if (archetype === 'female') {
    return {
      head: lerpRgb(p.clouds, [255, 248, 236], 0.45),
      arms: lerpRgb(p.shallows, p.clouds, 0.35),
      body: lerpRgb(p.atmosphere, p.savanna, 0.25),
      skirt: lerpRgb(p.cityLight, p.shallows, 0.45),
      legs: lerpRgb(p.shallows, p.highland, 0.45),
      accent: lerpRgb(p.cityLight, [255, 250, 238], 0.52),
      hair: lerpRgb(p.forest, p.oceanLit, 0.45),
    };
  }
  if (archetype === 'funk') {
    return {
      head: lerpRgb(p.highland, [255, 244, 224], 0.42),
      arms: lerpRgb(p.savanna, p.clouds, 0.32),
      body: lerpRgb(p.oceanLit, p.atmosphere, 0.55),
      skirt: p.savanna,
      legs: lerpRgb(p.forest, p.shallows, 0.52),
      accent: lerpRgb(p.cityLight, [255, 252, 220], 0.65), // bright neon visor & kicks
      hair: lerpRgb(p.oceanDeep, p.forest, 0.55), // rich deep afro crown
    };
  }
  if (archetype === 'rave') {
    return {
      head: lerpRgb(p.clouds, [255, 250, 246], 0.5),
      arms: lerpRgb(p.highland, p.clouds, 0.4),
      body: lerpRgb(p.atmosphere, p.cityLight, 0.42),
      skirt: lerpRgb(p.cityLight, p.clouds, 0.38),
      legs: lerpRgb(p.shallows, p.clouds, 0.35),
      accent: lerpRgb(p.cityLight, [255, 252, 240], 0.68), // glowing rave leg warmers & headphones
      hair: lerpRgb(p.oceanLit, p.forest, 0.5), // vivid space buns
    };
  }
  return {
    head: lerpRgb(p.clouds, [255, 246, 232], 0.45),
    arms: lerpRgb(p.shallows, p.clouds, 0.35),
    body: lerpRgb(p.atmosphere, p.savanna, 0.3),
    skirt: p.savanna,
    legs: lerpRgb(p.oceanLit, p.shallows, 0.5),
    accent: lerpRgb(p.cityLight, [255, 250, 238], 0.52),
    hair: p.forest,
  };
}

function pickOpenWingTarget(ball: GlobeBody, minV: number, maxV: number): { u: number; v: number } {
  const s = worldState.screensaverBlend;
  const vSpan = Math.max(0.12, maxV - minV);

  if (worldState.viewportW <= 760) {
    return {
      u: 0.12 + Math.random() * 0.76,
      v: minV + Math.random() * vSpan,
    };
  }

  // In screensaver mode: full 360-degree playground around the central turntable (top, bottom, left, right)
  if (s > 0.35) {
    const zoneRoll = Math.random();
    if (zoneRoll < 0.27) {
      // Swoop high across the sky right above the turntable & title
      return {
        u: 0.18 + Math.random() * 0.64,
        v: minV + Math.random() * Math.min(0.12, vSpan * 0.28),
      };
    }
    if (zoneRoll < 0.54) {
      // Glide underneath the spinning turntable right above the live waveform
      return {
        u: 0.18 + Math.random() * 0.64,
        v: Math.max(minV, maxV - Math.min(0.13, vSpan * 0.26) + Math.random() * Math.min(0.13, vSpan * 0.26)),
      };
    }
    // Left or right wide wings (any vertical height)
    const goRight = Math.random() < 0.5;
    return {
      u: goRight ? 0.68 + Math.random() * 0.23 : 0.09 + Math.random() * 0.23,
      v: minV + Math.random() * vSpan,
    };
  }

  // Standard UI mode: spread cleanly across left & right wings with occasional cross-wing visits
  const isRightSquad = ball.id === 0 || ball.id === 2;
  const preferRight = isRightSquad ? Math.random() < 0.74 : Math.random() < 0.26;
  const u = preferRight
    ? ball.id === 2
      ? 0.8 + Math.random() * 0.11
      : 0.69 + Math.random() * 0.14
    : ball.id === 3
      ? 0.09 + Math.random() * 0.11
      : 0.17 + Math.random() * 0.14;
  return {
    u,
    v: minV + Math.random() * vSpan,
  };
}

function startOppositeSexRendezvous(ball: GlobeBody, nowSec: number): boolean {
  const candidates = getOppositeSexGlobes(ball).filter((g) => !g.isDragging);
  if (candidates.length === 0) return false;

  // Prefer a partner not already locked onto someone else (or pick randomly between the two)
  const freeCandidates = candidates.filter((g) => g.partnerId === -1 || g.partnerId === ball.id);
  const pool = freeCandidates.length > 0 ? freeCandidates : candidates;
  const partner = pool[Math.floor(Math.random() * pool.length)];

  // Choose whichever horizontal side of the partner has more breathing room
  let side: -1 | 1 = ball.u <= partner.u ? -1 : 1;
  if (partner.u < 0.22) side = 1;
  else if (partner.u > 0.78) side = -1;

  ball.mode = 'rendezvous';
  ball.partnerId = partner.id;
  ball.partnerSide = side;
  ball.rendezvousGreeted = false;
  ball.curlSign = Math.random() < 0.5 ? -1 : 1;
  const duration = 6.2 + Math.random() * 4.2;
  ball.nextDecisionSec = nowSec + duration;

  // Often the opposite-sex partner happily meets them halfway for a smooth duet!
  if (
    !partner.isDragging &&
    partner.mode !== 'flung' &&
    partner.partnerId === -1 &&
    nowSec >= partner.rendezvousCooldownUntil &&
    Math.random() < 0.58
  ) {
    partner.mode = 'rendezvous';
    partner.partnerId = ball.id;
    partner.partnerSide = side === 1 ? -1 : 1;
    partner.rendezvousGreeted = false;
    partner.nextDecisionSec = nowSec + duration * 0.92;
  }

  return true;
}

function pickNewBallTarget(ball: GlobeBody, nowSec: number, gentleGlide = false): void {
  const minV = getGlobeMinV(ball, worldState.viewportH);
  const maxV = getGlobeMaxV(ball, worldState.viewportH);
  const s = worldState.screensaverBlend;

  // If leaving a rendezvous, set a brief cooldown so they mingle with other partners too
  if (ball.mode === 'rendezvous') {
    ball.partnerId = -1;
    ball.rendezvousGreeted = false;
    ball.rendezvousCooldownUntil = nowSec + 4.2 + Math.random() * 3.5;
  }

  const canRendezvous = !gentleGlide && nowSec >= ball.rendezvousCooldownUntil;
  const rendezvousChance = lerp(0.42, 0.48, s);
  const orbitLoopChance = s > 0.35 && worldState.viewportW > 760 ? 0.30 : 0.0;
  const r = Math.random();

  if (canRendezvous && r < rendezvousChance) {
    if (startOppositeSexRendezvous(ball, nowSec)) {
      return;
    }
  }

  if (!gentleGlide && orbitLoopChance > 0 && r < rendezvousChance + orbitLoopChance) {
    // Graceful free fly-around loop orbiting the central 3D turntable (over top & under bottom)
    ball.mode = 'orbitLoop';
    ball.partnerId = -1;
    ball.loopPhase = Math.atan2(ball.v - 0.5, ball.u - 0.5);
    ball.loopDir = Math.random() < 0.5 ? 1 : -1;
    ball.curlSign = ball.loopDir;
    ball.nextDecisionSec = nowSec + 5.5 + Math.random() * 4.5;
    return;
  }

  const pt = pickOpenWingTarget(ball, minV, maxV);
  if (gentleGlide || r < 0.72) {
    ball.mode = 'glide';
    ball.partnerId = -1;
    ball.targetU = pt.u;
    ball.targetV = pt.v;
    ball.curlSign = Math.random() < 0.5 ? -1 : 1;
    ball.nextDecisionSec = nowSec + 4.8 + Math.random() * 3.8;
  } else if (r < 0.84 && s < 0.4) {
    ball.mode = 'levitate';
    ball.partnerId = -1;
    ball.targetU = Math.max(0.11, Math.min(0.89, ball.u + (Math.random() - 0.5) * 0.09));
    ball.targetV = Math.max(minV, Math.min(maxV, ball.v + (Math.random() - 0.5) * 0.06));
    ball.nextDecisionSec = nowSec + 3.2 + Math.random() * 2.8;
  } else {
    ball.mode = 'wander';
    ball.partnerId = -1;
    ball.targetU = pt.u;
    ball.targetV = pt.v;
    ball.curlSign = Math.random() < 0.5 ? -1 : 1;
    ball.nextDecisionSec = nowSec + 5.2 + Math.random() * 4.0;
  }
}

function refreshTitleAnchor(viewportW: number, viewportH: number): void {
  const nowMs = performance.now();
  if (nowMs - worldState.lastTitleMeasureMs < 1200) return;
  worldState.lastTitleMeasureMs = nowMs;

  const titleEl = document.querySelector<HTMLElement>('.hero-display-title');
  if (!titleEl || viewportW <= 0 || viewportH <= 0) return;

  const rect = titleEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  // Only anchor to the DOM title if it is reasonably near the viewport
  if (rect.bottom < -40 || rect.top > viewportH + 40) {
    worldState.titleTargetU = 0.5;
    worldState.titleTargetV = 0.27;
    worldState.titleTargetRxU = viewportW <= 760 ? 0.3 : 0.2;
    worldState.titleTargetRyV = viewportW <= 760 ? 0.12 : 0.13;
    return;
  }

  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const padPx = Math.max(46, Math.min(92, worldState.globes[0].screenRadius * 1.35));

  worldState.titleTargetU = Math.max(0.24, Math.min(0.76, cx / viewportW));
  worldState.titleTargetV = Math.max(0.18, Math.min(0.52, cy / viewportH));
  worldState.titleTargetRxU = Math.max(
    0.14,
    Math.min(0.38, (rect.width * 0.5 + padPx) / viewportW)
  );
  worldState.titleTargetRyV = Math.max(
    0.09,
    Math.min(0.24, (rect.height * 0.5 + padPx * 1.05 + 26) / viewportH)
  );
}

function refreshDancerObstacles(viewportW: number, viewportH: number): void {
  if (viewportW <= 760) {
    worldState.dancerObstacles = [];
    return;
  }
  // Softly steer autonomous globes around the center 3D turntable.
  // In screensaver mode, UI controls disappear so the obstacle tightens neatly around the vinyl platter,
  // opening smooth fly-over and fly-under corridors above and below the turntable.
  const s = worldState.screensaverBlend;
  const normalRadiusPx = Math.min(viewportW * 0.165, viewportH * 0.25, 225);
  const freeRadiusPx = Math.min(viewportW * 0.135, viewportH * 0.20, 178);
  const centerRadiusPx = lerp(normalRadiusPx, freeRadiusPx, s);
  const centerV = lerp(0.47, 0.50, s);
  worldState.dancerObstacles = [{ u: 0.5, v: centerV, radiusPx: centerRadiusPx }];
}

/**
 * Binds global pointer listeners so the user can grab, stop, drag, or fling
 * either of the two ASCII Globes at any time (even during title-orbit choreography).
 */
export function bindBallLightningInteraction(): () => void {
  const syncDocAttributes = () => {
    const root = document.documentElement;
    const anyDragging = worldState.globes.some((g) => g.isDragging);
    const anyHovered = worldState.globes.some((g) => g.isHovered);
    if (anyDragging) {
      root.setAttribute('data-globe-drag', 'true');
      root.removeAttribute('data-globe-hover');
    } else if (anyHovered) {
      root.setAttribute('data-globe-hover', 'true');
      root.removeAttribute('data-globe-drag');
    } else {
      root.removeAttribute('data-globe-hover');
      root.removeAttribute('data-globe-drag');
    }
  };

  const pickClosestGlobe = (clientX: number, clientY: number, radiusFactor: number): GlobeBody | null => {
    let best: GlobeBody | null = null;
    let bestDist = Infinity;
    for (const g of worldState.globes) {
      const d = Math.hypot(clientX - g.screenCx, clientY - g.screenCy);
      const hitRadius = g.screenRadius * radiusFactor * (g.kind === 'saturn' ? 1.18 : 1);
      if (d <= hitRadius && d < bestDist) {
        best = g;
        bestDist = d;
      }
    }
    return best;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (isInteractiveUiElement(e.target)) return;

    const hit = pickClosestGlobe(e.clientX, e.clientY, 1.4);
    if (!hit) return;

    hit.isDragging = true;
    hit.vu *= 0.25;
    hit.vv *= 0.25;
    hit.personalOrbitPauseUntil = performance.now() * 0.001 + 6;
    worldState.activeDragId = hit.id;
    worldState.pointerId = e.pointerId;
    worldState.downClientX = e.clientX;
    worldState.downClientY = e.clientY;
    worldState.downTimeMs = performance.now();
    worldState.lastMoveMs = worldState.downTimeMs;
    hit.dragTargetU = Math.max(0.07, Math.min(0.93, e.clientX / Math.max(1, worldState.viewportW)));
    hit.dragTargetV = Math.max(
      getGlobeMinV(hit, worldState.viewportH),
      Math.min(0.86, e.clientY / Math.max(1, worldState.viewportH))
    );
    syncDocAttributes();
  };

  const onPointerMove = (e: PointerEvent) => {
    const nowMs = performance.now();
    const dtSec = Math.max(0.006, (nowMs - worldState.lastMoveMs) * 0.001);
    worldState.lastMoveMs = nowMs;

    if (worldState.activeDragId !== -1) {
      const dragged = worldState.globes[worldState.activeDragId];
      const vw = Math.max(1, worldState.viewportW);
      const vh = Math.max(1, worldState.viewportH);
      const nextU = Math.max(0.07, Math.min(0.93, e.clientX / vw));
      const nextV = Math.max(getGlobeMinV(dragged, vh), Math.min(0.86, e.clientY / vh));
      const instVu = (nextU - dragged.dragTargetU) / dtSec;
      const instVv = (nextV - dragged.dragTargetV) / dtSec;
      dragged.vu = dragged.vu * 0.52 + Math.max(-0.75, Math.min(0.75, instVu)) * 0.48;
      dragged.vv = dragged.vv * 0.52 + Math.max(-0.75, Math.min(0.75, instVv)) * 0.48;
      dragged.dragTargetU = nextU;
      dragged.dragTargetV = nextV;
      dragged.personalOrbitPauseUntil = nowMs * 0.001 + 5;
      return;
    }

    const overUi = isInteractiveUiElement(e.target);
    const hovered = overUi ? null : pickClosestGlobe(e.clientX, e.clientY, 1.3);
    let changed = false;
    for (const g of worldState.globes) {
      const next = hovered === g;
      if (g.isHovered !== next) {
        g.isHovered = next;
        changed = true;
      }
    }
    if (changed) {
      syncDocAttributes();
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (worldState.activeDragId === -1) return;
    const dragged = worldState.globes[worldState.activeDragId];
    dragged.isDragging = false;
    dragged.partnerId = -1;
    worldState.activeDragId = -1;
    worldState.pointerId = -1;

    const nowMs = performance.now();
    const nowSec = nowMs * 0.001;
    const movedPx = Math.hypot(e.clientX - worldState.downClientX, e.clientY - worldState.downClientY);
    const heldMs = nowMs - worldState.downTimeMs;

    if (movedPx < 14 && heldMs < 320) {
      // Quick tap/click: smoothly stop the globe in place with a playful spin pause
      dragged.vu *= 0.12;
      dragged.vv *= 0.12;
      dragged.mode = 'levitate';
      dragged.targetU = dragged.u;
      dragged.targetV = dragged.v;
      dragged.nextDecisionSec = nowSec + 4.2;
      dragged.personalOrbitPauseUntil = nowSec + 4.2;
      dragged.spinSpeed = (dragged.baseSpin >= 0 ? 1 : -1) * 1.45;
      triggerGlobeDancerFlourish(dragged.id);
    } else if (Math.hypot(dragged.vu, dragged.vv) < 0.05) {
      // Held still and released -> stays gently parked where placed
      dragged.vu *= 0.2;
      dragged.vv *= 0.2;
      dragged.mode = 'levitate';
      dragged.targetU = dragged.u;
      dragged.targetV = dragged.v;
      dragged.nextDecisionSec = nowSec + 3.6;
      dragged.personalOrbitPauseUntil = nowSec + 3.6;
    } else {
      // Flung with smooth momentum & bounce physics
      dragged.mode = 'flung';
      dragged.nextDecisionSec = nowSec + 2.8;
      dragged.personalOrbitPauseUntil = nowSec + 4.2;
      const sign = dragged.baseSpin >= 0 ? 1 : -1;
      dragged.spinSpeed = sign * Math.min(1.8, 0.55 + Math.hypot(dragged.vu, dragged.vv) * 1.5);
    }
    syncDocAttributes();
  };

  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp, { passive: true });
  window.addEventListener('pointercancel', onPointerUp, { passive: true });

  return () => {
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    for (const g of worldState.globes) {
      g.isDragging = false;
      g.isHovered = false;
    }
    worldState.activeDragId = -1;
    syncDocAttributes();
  };
}

function stepSingleGlobe(
  ball: GlobeBody,
  dt: number,
  timeSec: number,
  audioLevel: number,
  globalOrbitSmooth: number
): void {
  // Smooth personal orbit weight so grabbing/throwing during an orbit never snaps
  const wantsPersonalOrbit = !ball.isDragging && timeSec >= ball.personalOrbitPauseUntil;
  const targetPersonalWeight = wantsPersonalOrbit ? 1 : 0;
  const weightRate = wantsPersonalOrbit ? 0.55 : 5.5;
  ball.personalOrbitWeight +=
    (targetPersonalWeight - ball.personalOrbitWeight) * (1 - Math.exp(-dt * weightRate));

  const orbitBlend = globalOrbitSmooth * ball.personalOrbitWeight;

  const minV = getGlobeMinV(ball, worldState.viewportH);
  const maxV = getGlobeMaxV(ball, worldState.viewportH);
  const s = worldState.screensaverBlend;

  if (ball.isDragging) {
    ball.partnerId = -1;
    const du = ball.dragTargetU - ball.u;
    const dv = ball.dragTargetV - ball.v;
    const follow = 1 - Math.exp(-dt * 18);
    ball.u += du * follow;
    ball.v += dv * follow;
    const sign = ball.baseSpin >= 0 ? 1 : -1;
    ball.spinSpeed = sign * Math.min(1.9, 0.55 + Math.hypot(ball.vu, ball.vv) * 1.25);
  } else if (ball.mode === 'flung' && orbitBlend < 0.25) {
    ball.u += ball.vu * dt;
    ball.v += ball.vv * dt;
    const damp = Math.pow(0.36, dt);
    ball.vu *= damp;
    ball.vv *= damp;

    const flungMaxV = Math.max(0.72, maxV);
    if (ball.u < 0.08 || ball.u > 0.92) {
      ball.vu = -ball.vu * 0.78;
      ball.u = Math.max(0.08, Math.min(0.92, ball.u));
    }
    if (ball.v < minV || ball.v > flungMaxV) {
      ball.vv = -ball.vv * 0.78;
      ball.v = Math.max(minV, Math.min(flungMaxV, ball.v));
    }
    if (timeSec >= ball.nextDecisionSec || Math.hypot(ball.vu, ball.vv) < 0.022) {
      pickNewBallTarget(ball, timeSec, false);
    }
  } else {
    // 1. Free autonomous drift, opposite-sex rendezvous & screensaver turntable fly-around
    if (orbitBlend < 0.85 && timeSec >= ball.nextDecisionSec) {
      pickNewBallTarget(ball, timeSec, false);
    }

    // Dynamic target tracking when visiting an opposite-sex partner (boys <-> girls)
    let inCozyDuet = false;
    if (ball.mode === 'rendezvous') {
      const partner = ball.partnerId !== -1 ? worldState.globes[ball.partnerId] : null;
      if (!partner || partner.isDragging) {
        pickNewBallTarget(ball, timeSec, false);
      } else {
        const vw = Math.max(320, worldState.viewportW);
        const standoffPx =
          ball.screenRadius + getRingPadPx(ball) + partner.screenRadius + getRingPadPx(partner) + 34;
        const standoffU = standoffPx / vw;
        let desiredU = partner.u + ball.partnerSide * standoffU;
        if (desiredU < 0.09) {
          ball.partnerSide = 1;
          desiredU = partner.u + standoffU;
        } else if (desiredU > 0.91) {
          ball.partnerSide = -1;
          desiredU = partner.u - standoffU;
        }
        ball.targetU = Math.max(0.09, Math.min(0.91, desiredU));
        ball.targetV = Math.max(
          minV,
          Math.min(maxV, partner.v + Math.sin(timeSec * 1.15 + ball.breathPhase) * 0.022)
        );

        const distPx = Math.hypot((partner.u - ball.u) * vw, (partner.v - ball.v) * worldState.viewportH);
        if (distPx <= standoffPx + 42) {
          inCozyDuet = true;
          if (!ball.rendezvousGreeted) {
            ball.rendezvousGreeted = true;
            ball.collisionGlow = Math.max(ball.collisionGlow, 0.45);
            ball.spinSpeed += (ball.baseSpin >= 0 ? 1 : -1) * 0.45;
            triggerGlobeDancerFlourish(ball.id);
          }
        }
      }
    } else if (ball.mode === 'orbitLoop') {
      // Graceful free fly-around loop orbiting above, below & around the central 3D turntable
      if (s < 0.25) {
        pickNewBallTarget(ball, timeSec, true);
      } else {
        ball.loopPhase += ball.loopDir * dt * (0.34 + 0.04 * (ball.id % 2));
        const rxU = Math.min(0.41, 0.30 + (ball.id % 2) * 0.075);
        const ryV = Math.max(0.18, (maxV - minV) * (0.44 + ((ball.id + 1) % 2) * 0.06));
        const centerV = (minV + maxV) * 0.5;
        ball.targetU = Math.max(0.09, Math.min(0.91, 0.5 + Math.cos(ball.loopPhase) * rxU));
        ball.targetV = Math.max(minV, Math.min(maxV, centerV + Math.sin(ball.loopPhase) * ryV));
      }
    }

    const duFree = ball.targetU - ball.u;
    const dvFree = ball.targetV - ball.v;
    const distFree = Math.hypot(duFree, dvFree);
    if (
      orbitBlend < 0.5 &&
      distFree < 0.032 &&
      ball.mode !== 'levitate' &&
      ball.mode !== 'rendezvous' &&
      ball.mode !== 'orbitLoop'
    ) {
      pickNewBallTarget(ball, timeSec, false);
    }

    const freeSpeedScale = lerp(1.0, 1.38, s);
    const pull =
      ball.mode === 'orbitLoop'
        ? 0.46
        : ball.mode === 'rendezvous'
          ? inCozyDuet
            ? 0.16
            : 0.36
          : ball.mode === 'glide'
            ? 0.32
            : ball.mode === 'levitate'
              ? 0.1
              : 0.22;
    const maxFreeSpd =
      (ball.mode === 'orbitLoop'
        ? 0.095
        : ball.mode === 'rendezvous'
          ? inCozyDuet
            ? 0.036
            : 0.088
          : ball.mode === 'glide'
            ? 0.074
            : ball.mode === 'levitate'
              ? 0.018
              : 0.048) * freeSpeedScale;

    const dirU = distFree > 0.001 ? duFree / distFree : 0;
    const dirV = distFree > 0.001 ? dvFree / distFree : 0;
    const curlWave =
      Math.sin(timeSec * 0.82 + ball.u * 6 + ball.breathPhase) * 0.65 +
      Math.cos(timeSec * 1.12 - ball.v * 7 - ball.breathPhase) * 0.35;
    const curlStrength =
      ball.mode === 'orbitLoop'
        ? 0.03
        : ball.mode === 'rendezvous'
          ? inCozyDuet
            ? 0.02
            : 0.065
          : ball.mode === 'wander'
            ? 0.075
            : ball.mode === 'glide'
              ? 0.095
              : 0.025;
    const freeAccelU = dirU * pull - dirV * curlStrength * ball.curlSign * curlWave;
    const freeAccelV = dirV * pull + dirU * curlStrength * ball.curlSign * curlWave;

    // 2. Smooth orbital spring-damper acceleration around "ToniVecherRadio"
    let orbitAccelU = 0;
    let orbitAccelV = 0;
    if (orbitBlend > 0.002) {
      const phase = worldState.orbitAngle + ball.id * (Math.PI * 0.5);
      const desiredU = worldState.titleU + Math.cos(phase) * worldState.titleRxU;
      const desiredV = worldState.titleV + Math.sin(phase) * worldState.titleRyV;
      // Tangent velocity of the moving orbital target for silky, lag-free tracking
      const omega = 0.52;
      const desiredVu = -Math.sin(phase) * worldState.titleRxU * omega;
      const desiredVv = Math.cos(phase) * worldState.titleRyV * omega;
      const kp = 3.2;
      const kd = 2.6;
      orbitAccelU = (desiredU - ball.u) * kp + (desiredVu - ball.vu) * kd;
      orbitAccelV = (desiredV - ball.v) * kp + (desiredVv - ball.vv) * kd;
    }

    // Smoothly blend free drift and orbital choreography without any sudden velocity jump
    const accelU = lerp(freeAccelU, orbitAccelU, orbitBlend);
    const accelV = lerp(freeAccelV, orbitAccelV, orbitBlend);

    const dragPow = lerp(0.34, 0.82, orbitBlend);
    ball.vu = (ball.vu + accelU * dt) * Math.pow(dragPow, dt);
    ball.vv = (ball.vv + accelV * dt) * Math.pow(dragPow, dt);

    const maxSpd = lerp(maxFreeSpd, 0.24, orbitBlend);
    const spd = Math.hypot(ball.vu, ball.vv);
    if (spd > maxSpd) {
      ball.vu = (ball.vu / spd) * maxSpd;
      ball.vv = (ball.vv / spd) * maxSpd;
    }

    ball.u += ball.vu * dt;
    ball.v += ball.vv * dt;

    // Soft elastic screen boundaries (smoothly expanding in screensaver mode)
    if (ball.u < 0.08) {
      ball.u = 0.08;
      if (ball.vu < 0) ball.vu = -ball.vu * 0.72;
    } else if (ball.u > 0.92) {
      ball.u = 0.92;
      if (ball.vu > 0) ball.vu = -ball.vu * 0.72;
    }
    if (ball.v < minV) {
      ball.v = minV;
      if (ball.vv < 0) ball.vv = -ball.vv * 0.72;
    } else if (ball.v > maxV) {
      ball.v = maxV;
      if (ball.vv > 0) ball.vv = -ball.vv * 0.72;
    }
  }

  // Smooth spin relaxation
  const targetSpin =
    ball.baseSpin +
    (ball.baseSpin >= 0 ? 1 : -1) * (audioLevel * 0.2 + orbitBlend * 0.22);
  ball.spinSpeed += (targetSpin - ball.spinSpeed) * (1 - Math.exp(-dt * 2.4));
  ball.spinAngle += ball.spinSpeed * dt;
  ball.collisionGlow *= Math.exp(-dt * 2.8);
}

/**
 * Strict 3-circle vertical capsule collision (sphere + dancer torso + dancer head/arms)
 * across all pairs of floating globes so neither spheres, Saturn rings, nor dancers ever overlap.
 */
function resolveGlobeCollision(
  dt: number,
  viewportW: number,
  viewportH: number,
  passIndex = 0
): void {
  const globes = worldState.globes;
  const isPositionalPass = passIndex > 0;

  for (let i = 0; i < globes.length; i++) {
    for (let j = i + 1; j < globes.length; j++) {
      const a = globes[i];
      const b = globes[j];
      const ax = a.u * viewportW;
      const ay = a.v * viewportH;
      const bx = b.u * viewportW;
      const by = b.v * viewportH;

      const aSphereR = a.screenRadius + getRingPadPx(a);
      const aTorsoY = ay - a.screenRadius * 1.42;
      const aTorsoR = a.screenRadius * 0.86;
      const aHeadY = ay - a.screenRadius * 2.28;
      const aHeadR = a.screenRadius * 0.82;

      const bSphereR = b.screenRadius + getRingPadPx(b);
      const bTorsoY = by - b.screenRadius * 1.42;
      const bTorsoR = b.screenRadius * 0.86;
      const bHeadY = by - b.screenRadius * 2.28;
      const bHeadR = b.screenRadius * 0.82;

      const aNodes: readonly [number, number, number][] = [
        [ax, ay, aSphereR],
        [ax, aTorsoY, aTorsoR],
        [ax, aHeadY, aHeadR],
      ];
      const bNodes: readonly [number, number, number][] = [
        [bx, by, bSphereR],
        [bx, bTorsoY, bTorsoR],
        [bx, bHeadY, bHeadR],
      ];

      let bestOverlap = 0;
      let bestDx = 0;
      let bestDy = 0;
      let bestDist = 1;
      let bestMinDist = 1;

      for (let na = 0; na < 3; na++) {
        const [x1, y1, r1] = aNodes[na];
        for (let nb = 0; nb < 3; nb++) {
          const [x2, y2, r2] = bNodes[nb];
          const pad = na === 0 && nb === 0 ? 18 : 15;
          const minDist = r1 + r2 + pad;
          const pdx = x2 - x1;
          const pdy = y2 - y1;
          const pdist = Math.hypot(pdx, pdy);
          const overlap = minDist - pdist;
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            bestDx = pdx;
            bestDy = pdy;
            bestDist = pdist;
            bestMinDist = minDist;
          }
        }
      }

      if (bestOverlap <= 0) continue;

      let dx = bestDx;
      let dy = bestDy;
      let dist = bestDist;
      const minDist = bestMinDist;

      // Encourage clean side-by-side separation rather than vertical stacking when nearly aligned in X
      if (Math.abs(dx) < 28) {
        dx += (ax <= bx ? 1 : -1) * 28;
        dist = Math.hypot(dx, dy);
      }

      if (dist < 0.001) {
        dx = i < j ? 1 : -1;
        dy = 0;
        dist = 1;
      }

      const nx = dx / dist;
      const ny = dy / dist;
      const overlapPx = bestOverlap;
      const overlapRatio = clamp01(overlapPx / minDist);

      const minVa = getGlobeMinV(a, viewportH);
      const maxVa = Math.max(0.72, getGlobeMaxV(a, viewportH));
      const minVb = getGlobeMinV(b, viewportH);
      const maxVb = Math.max(0.72, getGlobeMaxV(b, viewportH));

      if (isPositionalPass) {
        // Hard residual separation pass so no two dancers/globes ever stay overlapped
        const pushPx = overlapPx * 0.88;
        if (a.isDragging && !b.isDragging) {
          b.u = Math.max(0.08, Math.min(0.92, b.u + (nx * pushPx) / viewportW));
          b.v = Math.max(minVb, Math.min(maxVb, b.v + (ny * pushPx) / viewportH));
        } else if (b.isDragging && !a.isDragging) {
          a.u = Math.max(0.08, Math.min(0.92, a.u - (nx * pushPx) / viewportW));
          a.v = Math.max(minVa, Math.min(maxVa, a.v - (ny * pushPx) / viewportH));
        } else if (!a.isDragging && !b.isDragging) {
          const halfPush = pushPx * 0.5;
          a.u = Math.max(0.08, Math.min(0.92, a.u - (nx * halfPush) / viewportW));
          a.v = Math.max(minVa, Math.min(maxVa, a.v - (ny * halfPush) / viewportH));
          b.u = Math.max(0.08, Math.min(0.92, b.u + (nx * halfPush) / viewportW));
          b.v = Math.max(minVb, Math.min(maxVb, b.v + (ny * halfPush) / viewportH));
        }
        continue;
      }

      const vax = a.vu * viewportW;
      const vay = a.vv * viewportH;
      const vbx = b.vu * viewportW;
      const vby = b.vv * viewportH;

      const relVn = (vbx - vax) * nx + (vby - vay) * ny;
      const springAccelPx = (160 + overlapRatio * 460) * overlapRatio;
      const impulsePx = relVn < 0 ? -(1 + 0.84) * relVn * 0.5 : 0;
      const pushPx = overlapPx * Math.min(0.75, Math.max(0.55, dt * 15));

      if (a.isDragging && !b.isDragging) {
        const deltaV = (impulsePx * 1.45 + springAccelPx * dt) * 1.15;
        b.vu += (nx * deltaV) / viewportW;
        b.vv += (ny * deltaV) / viewportH;
        b.u = Math.max(0.08, Math.min(0.92, b.u + (nx * pushPx) / viewportW));
        b.v = Math.max(minVb, Math.min(maxVb, b.v + (ny * pushPx) / viewportH));
        b.mode = 'flung';
        b.partnerId = -1;
        b.nextDecisionSec = Math.max(b.nextDecisionSec, worldState.lastStepSec + 1.8);
        b.personalOrbitPauseUntil = Math.max(b.personalOrbitPauseUntil, worldState.lastStepSec + 2.4);
      } else if (b.isDragging && !a.isDragging) {
        const deltaV = (impulsePx * 1.45 + springAccelPx * dt) * 1.15;
        a.vu -= (nx * deltaV) / viewportW;
        a.vv -= (ny * deltaV) / viewportH;
        a.u = Math.max(0.08, Math.min(0.92, a.u - (nx * pushPx) / viewportW));
        a.v = Math.max(minVa, Math.min(maxVa, a.v - (ny * pushPx) / viewportH));
        a.mode = 'flung';
        a.partnerId = -1;
        a.nextDecisionSec = Math.max(a.nextDecisionSec, worldState.lastStepSec + 1.8);
        a.personalOrbitPauseUntil = Math.max(a.personalOrbitPauseUntil, worldState.lastStepSec + 2.4);
      } else if (!a.isDragging && !b.isDragging) {
        const deltaV = impulsePx + springAccelPx * dt;
        a.vu -= (nx * deltaV) / viewportW;
        a.vv -= (ny * deltaV) / viewportH;
        b.vu += (nx * deltaV) / viewportW;
        b.vv += (ny * deltaV) / viewportH;

        const halfPush = pushPx * 0.5;
        a.u = Math.max(0.08, Math.min(0.92, a.u - (nx * halfPush) / viewportW));
        a.v = Math.max(minVa, Math.min(maxVa, a.v - (ny * halfPush) / viewportH));
        b.u = Math.max(0.08, Math.min(0.92, b.u + (nx * halfPush) / viewportW));
        b.v = Math.max(minVb, Math.min(maxVb, b.v + (ny * halfPush) / viewportH));
      }

      const impactGlow = Math.min(1, 0.35 + overlapRatio * 0.9);
      a.collisionGlow = Math.max(a.collisionGlow, impactGlow);
      b.collisionGlow = Math.max(b.collisionGlow, impactGlow);
      if (relVn < -18) {
        a.spinSpeed += a.baseSpin >= 0 ? 0.14 : -0.14;
        b.spinSpeed += b.baseSpin >= 0 ? 0.14 : -0.14;
      }
    }
  }
}

/**
 * Smoothly steers both ASCII globes around the two dancing figures above "T" and "o"
 * so the globes gracefully arc around them without overlapping or snapping.
 */
function resolveDancerAvoidance(dt: number, viewportW: number, viewportH: number): void {
  const obstacles = worldState.dancerObstacles;
  if (obstacles.length === 0 || viewportW <= 0 || viewportH <= 0) return;

  for (const ball of worldState.globes) {
    if (ball.isDragging) continue;

    let bx = ball.u * viewportW;
    let by = ball.v * viewportH;
    let vx = ball.vu * viewportW;
    let vy = ball.vv * viewportH;

    for (const obs of obstacles) {
      const ox = obs.u * viewportW;
      const oy = obs.v * viewportH;
      let dx = bx - ox;
      let dy = by - oy;
      let dist = Math.hypot(dx, dy);

      const hardRadius = ball.screenRadius + obs.radiusPx + 14;
      const softRadius = hardRadius + 38;
      if (dist >= softRadius) continue;

      if (dist < 0.001) {
        dx = ball.id % 2 === 0 ? 1 : -1;
        dy = -0.5;
        dist = Math.hypot(dx, dy);
      }

      const nx = dx / dist;
      const ny = dy / dist;
      const proximity = clamp01((softRadius - dist) / (softRadius - hardRadius));

      // Stronger tangential glide so globes smoothly curve OVER or UNDER the vinyl turntable
      const tx = -ny;
      const ty = nx;
      const targetDx = ball.targetU * viewportW - bx;
      const targetDy = ball.targetV * viewportH - by;
      const aimDot = targetDx * tx + targetDy * ty;
      const velDot = vx * tx + vy * ty;
      const tangentSign = Math.abs(aimDot) > 12 ? (aimDot >= 0 ? 1 : -1) : velDot >= 0 ? 1 : -1;
      const steerAccelPx = (78 + proximity * 240) * proximity;
      const glideAccelPx = (68 + proximity * 125) * proximity * tangentSign;

      vx += (nx * steerAccelPx + tx * glideAccelPx) * dt;
      vy += (ny * steerAccelPx + ty * glideAccelPx) * dt;

      // Hard clearance guard: keep globes cleanly outside the central turntable platter
      if (dist < hardRadius) {
        const overlap = hardRadius - dist;
        const vn = vx * nx + vy * ny;
        if (vn < 0) {
          vx -= nx * vn * 1.25;
          vy -= ny * vn * 1.25;
        }
        const push = overlap * Math.min(0.58, dt * 14);
        bx += nx * push;
        by += ny * push;

        // If the globe's autonomous target sits inside the turntable zone (not during rendezvous/orbit), nudge it clear
        if (ball.mode !== 'rendezvous' && ball.mode !== 'orbitLoop') {
          const tdx = ball.targetU * viewportW - ox;
          const tdy = ball.targetV * viewportH - oy;
          if (Math.hypot(tdx, tdy) < softRadius) {
            const maxVTgt = getGlobeMaxV(ball, viewportH);
            const minVTgt = getGlobeMinV(ball, viewportH);
            ball.targetU = Math.max(0.09, Math.min(0.91, (ox + nx * (softRadius + 40)) / viewportW));
            ball.targetV = Math.max(minVTgt, Math.min(maxVTgt, (oy + ny * (softRadius + 40)) / viewportH));
          }
        }
      }
    }

    const minV = getGlobeMinV(ball, viewportH);
    const maxV = getGlobeMaxV(ball, viewportH);
    ball.u = Math.max(0.08, Math.min(0.92, bx / viewportW));
    ball.v = Math.max(minV, Math.min(maxV, by / viewportH));
    ball.vu = vx / viewportW;
    ball.vv = vy / viewportH;
  }
}

const SATURN_RING_TILT = -0.34;
const COS_RING_TILT = Math.cos(SATURN_RING_TILT);
const SIN_RING_TILT = Math.sin(SATURN_RING_TILT);
const SATURN_RING_SQUASH = 0.31;

function renderSaturnRingHalf(
  ctx: CanvasRenderingContext2D,
  ball: GlobeBody,
  opts: {
    cx: number;
    cy: number;
    radius: number;
    width: number;
    height: number;
    cellStep: number;
    spin: number;
    beatSwell: number;
    sampleSkyMask: (px: number, py: number) => number;
    isFront: boolean;
  }
): void {
  const { cx, cy, radius, width, height, cellStep, spin, beatSwell, sampleSkyMask, isFront } = opts;
  const palette = ball.palette;
  const step = Math.max(5, cellStep - 1);
  const halfStep = step * 0.5;
  const tile = step + 0.5;
  const outerExtentX = Math.ceil(radius * 2.08);
  const outerExtentY = Math.ceil(radius * 1.05);
  const startX = cx - Math.floor(outerExtentX / step) * step;
  const endX = cx + outerExtentX;
  const startY = Math.max(0, cy - Math.floor(outerExtentY / step) * step);
  const endY = Math.min(height, cy + outerExtentY);

  ctx.globalCompositeOperation = 'source-over';

  for (let py = startY; py <= endY; py += step) {
    const dy = py - cy;
    for (let px = startX; px <= endX; px += step) {
      if (px < 0 || px > width) continue;
      const dx = px - cx;

      // Rotate into ring plane and un-squash perspective
      const rx = dx * COS_RING_TILT - dy * SIN_RING_TILT;
      const ry = (dx * SIN_RING_TILT + dy * COS_RING_TILT) / SATURN_RING_SQUASH;

      if (isFront ? ry < 0 : ry >= 0) continue;

      const rr = Math.hypot(rx, ry) / radius;
      if (rr < 1.2 || rr > 2.02) continue;
      // Cassini division dark gap between inner bright B-ring and outer A-ring
      if (rr > 1.56 && rr < 1.66) continue;

      const skyMask = sampleSkyMask(px, py);
      if (skyMask < 0.08) continue;

      const isInnerRing = rr <= 1.56;
      const ringBand = 0.5 + 0.5 * Math.sin(rr * 26 + spin * 0.35);
      // Soft planet shadow cast on the back-right quadrant of the ring
      const shadowZone = !isFront && rx > radius * 0.25 && Math.abs(ry) < radius * 1.45 ? 0.52 : 1.0;
      const lit = (isInnerRing ? 0.84 + ringBand * 0.34 : 0.64 + ringBand * 0.3) * shadowZone * (0.94 + beatSwell * 0.1);

      const baseRgb = isInnerRing
        ? lerpRgb(lerpRgb(palette.highland, palette.cityLight, 0.3), palette.clouds, ringBand * 0.6)
        : lerpRgb(palette.shallows, palette.atmosphere, ringBand * 0.55);

      const finalR = baseRgb[0] * lit;
      const finalG = baseRgb[1] * lit;
      const finalB = baseRgb[2] * lit;

      const ringAlpha = skyMask * (isInnerRing ? 0.92 : 0.76);
      ctx.fillStyle = cachedRgba(finalR * 0.62, finalG * 0.62, finalB * 0.62, ringAlpha * 0.88);
      ctx.fillRect(px - halfStep, py - halfStep, tile, tile);

      const glyph = isInnerRing
        ? ringBand > 0.68
          ? '▓'
          : ringBand > 0.32
            ? '▒'
            : '='
        : ringBand > 0.55
          ? '░'
          : '·';

      const glyphR = finalR * 1.25;
      const glyphG = finalG * 1.25;
      const glyphB = finalB * 1.25;
      const peak = Math.max(glyphR, glyphG, glyphB);
      const cap = peak > MAX_CHANNEL_BRIGHTNESS ? MAX_CHANNEL_BRIGHTNESS / peak : 1;
      ctx.fillStyle = cachedRgba(glyphR * cap, glyphG * cap, glyphB * cap, Math.min(1, ringAlpha * 1.08));
      ctx.fillText(glyph, px, py);
    }
  }
}

function renderSingleGlobe(
  ctx: CanvasRenderingContext2D,
  ball: GlobeBody,
  opts: {
    cx: number;
    cy: number;
    radius: number;
    width: number;
    height: number;
    cellStep: number;
    animate: boolean;
    timeSec: number;
    glitchStrength: number;
    beatSwell: number;
    skyHarmRgb: Rgb;
    sampleSkyMask: (px: number, py: number) => number;
  }
): void {
  const {
    cx,
    cy,
    radius,
    width,
    height,
    cellStep,
    animate,
    timeSec,
    glitchStrength,
    beatSwell,
    skyHarmRgb,
    sampleSkyMask,
  } = opts;

  const palette = ball.palette;
  const halfCell = cellStep * 0.5;
  const tileOverlap = cellStep + 0.6;
  const spin = animate ? ball.spinAngle : GLOBE_INITIAL_SPECS[ball.id].spinAngle;
  const cloudSpin = spin * 1.24;
  const cosSpin = Math.cos(spin);
  const sinSpin = Math.sin(spin);

  // Soft celestial atmospheric corona breathing in channel tempo + soft collision bloom
  const [ar, ag, ab] = palette.atmosphere;
  const glowBoost = ball.collisionGlow * 0.18 + (ball.isDragging ? 0.08 : 0);
  const haloRadius = radius * (1.28 + (animate ? beatSwell * 0.06 : 0) + ball.collisionGlow * 0.08);
  const halo = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, haloRadius);
  halo.addColorStop(
    0,
    `rgba(${Math.round(ar)},${Math.round(ag)},${Math.round(ab)},${Math.min(0.55, 0.28 + beatSwell * 0.08 + glowBoost).toFixed(3)})`
  );
  halo.addColorStop(
    0.65,
    `rgba(${Math.round(ar)},${Math.round(ag)},${Math.round(ab)},${Math.min(0.24, 0.09 + beatSwell * 0.04 + glowBoost * 0.4).toFixed(3)})`
  );
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
  ctx.fill();

  // Back half of Saturn's 3D ring sits behind the planet sphere
  if (ball.kind === 'saturn') {
    renderSaturnRingHalf(ctx, ball, {
      cx,
      cy,
      radius,
      width,
      height,
      cellStep,
      spin,
      beatSwell,
      sampleSkyMask,
      isFront: false,
    });
  }

  // Flush-tiled voxel blocks + crisp illuminated ASCII glyphs on 3D sphere
  ctx.globalCompositeOperation = 'source-over';
  const invRadius = 1 / radius;
  const radiusSq = radius * radius;
  const startX = cx - Math.floor(radius / cellStep) * cellStep;
  const endX = cx + radius;
  const startY = Math.max(0, cy - Math.floor(radius / cellStep) * cellStep);
  const endY = Math.min(height, cy + radius);
  const tickGlitch = glitchStrength > 0.2 ? Math.floor(timeSec * 12) : 0;

  for (let py = startY; py <= endY; py += cellStep) {
    const dy = py - cy;
    const dySq = dy * dy;
    const ny = -dy * invRadius;

    const rowSeed = Math.sin((py + tickGlitch * 13 + ball.id * 37) * 19.37) * 43758.5453;
    const rowJitterX =
      glitchStrength > 0.2 && rowSeed - Math.floor(rowSeed) > 0.89
        ? Math.round((rowSeed - Math.floor(rowSeed) - 0.945) * 70)
        : 0;

    for (let px = startX; px <= endX; px += cellStep) {
      if (px < 0 || px > width) continue;
      const dx = px - cx;
      const rSq = dx * dx + dySq;
      if (rSq > radiusSq) continue;

      const skyMask = sampleSkyMask(px, py);
      if (skyMask < 0.08) continue;

      const nx = dx * invRadius;
      const nz = Math.sqrt(Math.max(0, 1 - rSq / radiusSq));

      const ndotl = nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z;
      const diffuse = smoothstep(-0.22, 0.84, ndotl);
      const fresnel = Math.pow(1 - nz, 2.45);

      const py1 = ny * COS_PITCH - nz * SIN_PITCH;
      const pz1 = ny * SIN_PITCH + nz * COS_PITCH;
      const tx = nx * COS_TILT - py1 * SIN_TILT;
      const ty = nx * SIN_TILT + py1 * COS_TILT;
      const tz = pz1;

      const sx = tx * cosSpin + tz * sinSpin;
      const sz = -tx * sinSpin + tz * cosSpin;
      const lat = Math.asin(Math.max(-1, Math.min(1, ty)));
      const lon = Math.atan2(sx, sz);

      let baseRgb: Rgb;
      let glyph = '~';
      let litScale = 0.26 + diffuse * 0.9;

      if (ball.kind === 'saturn') {
        // Banded gas-giant atmosphere with flowing zonal streams & storm oval
        const swirl = Math.sin(lon * 3.0 + Math.sin(lat * 6.0) * 1.4) * 0.08;
        const bLat = lat + swirl;
        const bandA = Math.sin(bLat * 10.5);
        const bandB = Math.cos(bLat * 21.0 + 0.8);
        const polarCap = Math.abs(lat) > 1.08;
        const stormDist = Math.hypot((lat + 0.28) * 2.2, Math.sin((lon - 0.7) * 0.5) * 2.0);
        if (stormDist < 0.36) {
          baseRgb = palette.cityLight;
          glyph = '@';
          litScale = 0.55 + diffuse * 0.82;
        } else if (polarCap) {
          baseRgb = palette.forest;
          glyph = ndotl > 0.2 ? '▒' : '░';
          litScale = 0.32 + diffuse * 0.75;
        } else if (bandA > 0.35) {
          baseRgb = lerpRgb(palette.highland, palette.clouds, Math.max(0, bandB) * 0.5);
          glyph = ndotl > 0.35 ? '▓' : ndotl > 0.05 ? '=' : '▒';
          litScale = 0.34 + diffuse * 0.9;
        } else if (bandA < -0.25) {
          baseRgb = lerpRgb(palette.oceanLit, palette.forest, Math.max(0, -bandB) * 0.45);
          glyph = ndotl > 0.3 ? '≈' : '~';
          litScale = 0.28 + diffuse * 0.85;
        } else {
          baseRgb = palette.savanna;
          glyph = ndotl > 0.25 ? '#' : '░';
          litScale = 0.3 + diffuse * 0.88;
        }
      } else if (ball.kind === 'disco') {
        // Faceted 3D mirror disco ball with rotating tiled glints synced to the beat
        const latCell = (lat + Math.PI * 0.5) * 4.2;
        const lonCell = ((lon + Math.PI) / (Math.PI * 2)) * 16;
        const rowId = Math.floor(latCell);
        const colId = Math.floor(lonCell);
        const tileEdge =
          Math.min(latCell - rowId, 1 - (latCell - rowId)) < 0.14 ||
          Math.min(lonCell - colId, 1 - (lonCell - colId)) < 0.14;
        const facetSeed = Math.sin(rowId * 127.1 + colId * 311.7) * 43758.5453;
        const facetRand = facetSeed - Math.floor(facetSeed);
        const sparkleWave =
          0.5 + 0.5 * Math.sin(facetRand * Math.PI * 2 + spin * 3.4 + beatSwell * 2.2);
        const glint = clamp01(diffuse * 0.65 + sparkleWave * 0.55 + beatSwell * 0.18 - (tileEdge ? 0.35 : 0));

        if (tileEdge) {
          baseRgb = palette.oceanDeep;
          glyph = '·';
          litScale = 0.32 + diffuse * 0.35;
        } else if (glint > 0.86) {
          baseRgb = palette.clouds;
          glyph = sparkleWave > 0.72 ? '*' : '+';
          litScale = 1.22;
        } else if (glint > 0.64) {
          baseRgb = lerpRgb(palette.highland, palette.cityLight, facetRand * 0.55);
          glyph = glint > 0.76 ? '@' : '▓';
          litScale = 0.78 + diffuse * 0.48;
        } else if (glint > 0.38) {
          baseRgb = lerpRgb(palette.oceanLit, palette.savanna, facetRand);
          glyph = '▒';
          litScale = 0.45 + diffuse * 0.65;
        } else {
          baseRgb = palette.forest;
          glyph = '░';
          litScale = 0.28 + diffuse * 0.52;
        }
      } else {
        const terrain = sampleTerrain(lat, lon);
        const cloudCurl = sampleCloudSwirl(lat, lon - (cloudSpin - spin));
        const isCloud = cloudCurl > 0.54;

        if (isCloud) {
          baseRgb = palette.clouds;
          glyph = cloudCurl > 0.72 ? '▓' : cloudCurl > 0.62 ? '▒' : '░';
          litScale = 0.32 + diffuse * 0.92;
        } else if (terrain === TerrainCode.Ice) {
          baseRgb = palette.clouds;
          glyph = ndotl > 0.35 ? '▓' : ndotl > 0.05 ? '▒' : '░';
        } else if (terrain === TerrainCode.Highland) {
          baseRgb = palette.highland;
          glyph = ndotl > 0.4 ? '▓' : ndotl > 0.1 ? '#' : '▒';
        } else if (terrain === TerrainCode.Land) {
          const citySeed = Math.abs(Math.sin(lon * 53.7 + lat * 71.9));
          if (ndotl < -0.1 && citySeed > 0.94) {
            baseRgb = palette.cityLight;
            glyph = '*';
            litScale = 0.96;
          } else {
            const elevationVar = Math.sin(lon * 11 + lat * 7);
            baseRgb = elevationVar > 0.22 ? palette.savanna : palette.forest;
            glyph = ndotl > 0.42 ? '@' : ndotl > 0.14 ? '#' : '▒';
          }
        } else if (terrain === TerrainCode.Shallows) {
          baseRgb = palette.shallows;
          glyph = ndotl > 0.26 ? '+' : '≈';
        } else {
          baseRgb = lerpRgb(palette.oceanDeep, palette.oceanLit, diffuse);
          const hx = nx + LIGHT_X;
          const hy = ny + LIGHT_Y;
          const hz = nz + LIGHT_Z;
          const hLen = Math.hypot(hx, hy, hz) || 1;
          const spec = Math.pow(Math.max(0, hz / hLen), 22);
          if (spec > 0.34) {
            baseRgb = lerpRgb(baseRgb, palette.clouds, spec * 0.62);
            glyph = '*';
          } else {
            glyph = ndotl > 0.35 ? '≈' : ndotl > 0.0 ? '~' : '·';
          }
        }
      }

      const litR = baseRgb[0] * litScale;
      const litG = baseRgb[1] * litScale;
      const litB = baseRgb[2] * litScale;
      const shadowBlend = (1 - diffuse) * 0.36;
      const harmR = lerp(litR, palette.shadowTint[0], shadowBlend);
      const harmG = lerp(litG, palette.shadowTint[1], shadowBlend);
      const harmB = lerp(litB, palette.shadowTint[2], shadowBlend);

      const rimStrength = fresnel * (0.58 + ball.collisionGlow * 0.26);
      const finalR = lerp(lerp(harmR, skyHarmRgb[0], 0.12), palette.atmosphere[0] * 1.15, rimStrength);
      const finalG = lerp(lerp(harmG, skyHarmRgb[1], 0.12), palette.atmosphere[1] * 1.15, rimStrength);
      const finalB = lerp(lerp(harmB, skyHarmRgb[2], 0.12), palette.atmosphere[2] * 1.15, rimStrength);

      const drawX = px + rowJitterX;
      const edgeFade = smoothstep(1.0, 0.87, Math.sqrt(rSq) * invRadius);
      const cellAlpha = skyMask * (0.9 + 0.1 * edgeFade);

      ctx.fillStyle = cachedRgba(finalR * 0.62, finalG * 0.62, finalB * 0.62, cellAlpha);
      ctx.fillRect(drawX - halfCell, py - halfCell, tileOverlap, tileOverlap);

      const glyphR = finalR * 1.24;
      const glyphG = finalG * 1.24;
      const glyphB = finalB * 1.24;
      const peak = Math.max(glyphR, glyphG, glyphB);
      const glyphCap = peak > MAX_CHANNEL_BRIGHTNESS ? MAX_CHANNEL_BRIGHTNESS / peak : 1;
      ctx.fillStyle = cachedRgba(
        glyphR * glyphCap,
        glyphG * glyphCap,
        glyphB * glyphCap,
        Math.min(1, cellAlpha * 1.05)
      );
      ctx.fillText(glyph, drawX, py);
    }
  }

  // Front half of Saturn's 3D ring crosses cleanly in front of the planet equator
  if (ball.kind === 'saturn') {
    renderSaturnRingHalf(ctx, ball, {
      cx,
      cy,
      radius,
      width,
      height,
      cellStep,
      spin,
      beatSwell,
      sampleSkyMask,
      isFront: true,
    });
  }

  // Subtle orbiting light sparkles radiating off the Mirror Disco Ball
  if (ball.kind === 'disco') {
    const glintRgb = palette.cityLight;
    for (let s = 0; s < 6; s++) {
      const ang = spin * 1.3 + s * (Math.PI / 3);
      const dist = radius * (1.22 + 0.24 * Math.sin(timeSec * 2.2 + s * 1.7));
      const gx = cx + Math.cos(ang) * dist;
      const gy = cy + Math.sin(ang) * dist * 0.85;
      // Avoid cluttering right on top of the dancer's legs at the north pole
      if (gy < cy - radius * 0.65 && Math.abs(gx - cx) < radius * 0.55) continue;
      const twinkle = animate ? 0.42 + 0.58 * Math.pow(0.5 + 0.5 * Math.sin(timeSec * 4.2 + s * 2.1), 2) : 0.75;
      ctx.fillStyle = cachedRgba(glintRgb[0], glintRgb[1], glintRgb[2], Math.min(1, twinkle * (0.68 + beatSwell * 0.34)));
      ctx.fillText(s % 2 === 0 ? '*' : '+', gx, gy);
    }
  }
}

/**
 * Draws the paired interactive ASCII Globes in the active tab's color harmony,
 * with smooth palette crossfading, elastic spring-bounce collisions, periodic 1-minute
 * orbits around the radio title every 400–600 seconds, and full mouse/touch grab & fling.
 */
export function renderAsciiGlobeLayer(
  ctx: CanvasRenderingContext2D,
  opts: AsciiGlobeRenderOptions
): void {
  const {
    width,
    height,
    overscanTopPx = 0,
    timeSec,
    profile,
    pixels,
    sampleCols,
    sampleRows,
    scale,
    animate,
    glitchStrength = 0,
    audioLevel = 0,
  } = opts;

  const viewportW = Math.max(1, width - overscanTopPx * 2);
  const viewportH = Math.max(1, height - overscanTopPx * 2);
  const isMobile = viewportW <= 760;
  const isTablet = viewportW > 760 && viewportW <= 1100;

  worldState.viewportW = viewportW;
  worldState.viewportH = viewportH;
  worldState.overscanPx = overscanTopPx;

  const dt =
    worldState.lastStepSec > 0
      ? Math.max(0.004, Math.min(0.08, timeSec - worldState.lastStepSec))
      : 0.016;
  worldState.lastStepSec = timeSec;

  // 1. Smoothly crossfade all 4 globes' palettes into the active channel theme
  const targetQuad = resolveTargetPaletteQuad(profile);
  const paletteAlpha = animate ? 1 - Math.exp(-dt * 2.8) : 1;
  const targetPalettes: readonly GlobePalette[] = [
    targetQuad.earthA,
    targetQuad.earthB,
    targetQuad.saturn,
    targetQuad.disco,
  ];
  for (let i = 0; i < worldState.globes.length; i++) {
    worldState.globes[i].palette = interpolatePalette(
      worldState.globes[i].palette,
      targetPalettes[i],
      paletteAlpha
    );
  }

  // 2. Periodic 400–600s -> 60s orbit schedule around "ToniVecherRadio"
  if (!worldState.orbitInitialized) {
    worldState.orbitInitialized = true;
    worldState.nextOrbitStartSec = timeSec + randomOrbitWaitSec();
    worldState.orbitEndSec = 0;
  }

  let globalOrbitSmooth = 0;
  if (animate) {
    if (timeSec >= worldState.nextOrbitStartSec) {
      worldState.orbitEndSec = timeSec + ORBIT_DURATION_SEC;
      worldState.nextOrbitStartSec = worldState.orbitEndSec + randomOrbitWaitSec();
      // Align orbital angle smoothly with globe 0's current bearing from the title so entry has zero snap
      worldState.orbitAngle = Math.atan2(
        worldState.globes[0].v - worldState.titleV,
        worldState.globes[0].u - worldState.titleU
      );
    }

    const inOrbitWindow = timeSec < worldState.orbitEndSec;
    const prevRaw = worldState.orbitRawBlend;
    const blendStep = dt / ORBIT_TRANSITION_SEC;
    worldState.orbitRawBlend = clamp01(
      worldState.orbitRawBlend + (inOrbitWindow ? blendStep : -blendStep)
    );
    globalOrbitSmooth = smoothstep(0, 1, worldState.orbitRawBlend);

    // When leaving orbit window, assign gentle free-roam destinations so they coast outward naturally
    if (prevRaw > 0.5 && worldState.orbitRawBlend <= 0.5 && !inOrbitWindow) {
      for (const g of worldState.globes) {
        if (!g.isDragging) {
          pickNewBallTarget(g, timeSec, true);
        }
      }
    }

    if (worldState.orbitRawBlend > 0.001) {
      refreshTitleAnchor(viewportW, viewportH);
      const anchorEase = 1 - Math.exp(-dt * 3.0);
      worldState.titleU += (worldState.titleTargetU - worldState.titleU) * anchorEase;
      worldState.titleV += (worldState.titleTargetV - worldState.titleV) * anchorEase;
      worldState.titleRxU += (worldState.titleTargetRxU - worldState.titleRxU) * anchorEase;
      worldState.titleRyV += (worldState.titleTargetRyV - worldState.titleRyV) * anchorEase;
      worldState.orbitAngle += dt * 0.52;
    }
  }

  // 3. Base responsive radius for all 4 cosmic party globes
  const baseRadius = isMobile
    ? Math.max(28, Math.min(35, Math.round(viewportW * 0.08)))
    : isTablet
      ? Math.max(42, Math.min(52, Math.round(viewportW * 0.046)))
      : Math.max(48, Math.min(60, Math.round(Math.min(viewportW * 0.043, viewportH * 0.068))));

  const depthPresence = 0.94;
  const radii: number[] = [0, 0, 0, 0];
  for (let i = 0; i < worldState.globes.length; i++) {
    const g = worldState.globes[i];
    const breatheScale = animate
      ? 0.95 +
        0.06 * Math.sin(timeSec * 1.05 + g.breathPhase) +
        audioLevel * 0.05 +
        (g.isDragging ? 0.07 : 0)
      : 1;
    const r = Math.max(
      20,
      Math.round(baseRadius * g.radiusScale * breatheScale * (1 + Math.max(0, scale - 1) * 0.3))
    );
    radii[i] = r;
    g.screenRadius = r;
  }

  // 4. Sync screensaver freedom blend + step kinematics + turntable avoidance + 2-pass strict zero-overlap collision
  syncScreensaverState();
  const targetScreensaver = worldState.screensaverActive ? 1 : 0;
  worldState.screensaverBlend +=
    (targetScreensaver - worldState.screensaverBlend) * (1 - Math.exp(-dt * 1.45));

  if (animate) {
    refreshDancerObstacles(viewportW, viewportH);
    for (let i = 0; i < worldState.globes.length; i++) {
      stepSingleGlobe(worldState.globes[i], dt, timeSec, audioLevel, globalOrbitSmooth);
    }
    resolveDancerAvoidance(dt, viewportW, viewportH);
    resolveGlobeCollision(dt, viewportW, viewportH, 0);
    resolveGlobeCollision(dt, viewportW, viewportH, 1);
  } else {
    for (let i = 0; i < worldState.globes.length; i++) {
      worldState.globes[i].u = GLOBE_INITIAL_SPECS[i].u;
      worldState.globes[i].v = GLOBE_INITIAL_SPECS[i].v;
    }
  }

  const centers: Array<{ cx: number; cy: number }> = worldState.globes.map((g) => ({
    cx: Math.round(overscanTopPx + g.u * viewportW),
    cy: Math.round(overscanTopPx + g.v * viewportH),
  }));

  for (let i = 0; i < worldState.globes.length; i++) {
    worldState.globes[i].screenCx = centers[i].cx - overscanTopPx;
    worldState.globes[i].screenCy = centers[i].cy - overscanTopPx;
  }

  const cellStep = isMobile ? 5 : 6;
  const skyHarmRgb = parseHexRgb(profile.tintHex);
  const beatSwell = animate
    ? Math.pow(0.5 + 0.5 * Math.sin(timeSec * (profile.grooveBpm / 120) * Math.PI * 2), 1.6)
    : 0.5;

  const sampleSkyMask = (px: number, py: number): number => {
    const sx = Math.max(0, Math.min(sampleCols - 1, Math.floor((px / width) * sampleCols)));
    const sy = Math.max(0, Math.min(sampleRows - 1, Math.floor((py / height) * sampleRows)));
    const idx = (sy * sampleCols + sx) * 4;
    const lum = (54 * pixels[idx] + 183 * pixels[idx + 1] + 19 * pixels[idx + 2]) / 65280;
    return (0.56 + 0.44 * smoothstep(0.08, 0.3, lum)) * depthPresence;
  };

  ctx.save();

  // Subtle deep-cosmos upper sky veil tinted to the active tab
  const [sr, sg, sb] = worldState.globes[0].palette.shadowTint;
  const cosmosBottom = overscanTopPx + viewportH * 0.34;
  const cosmosVeil = ctx.createLinearGradient(0, overscanTopPx, 0, cosmosBottom);
  cosmosVeil.addColorStop(0, `rgba(${Math.round(sr)},${Math.round(sg)},${Math.round(sb)},0.2)`);
  cosmosVeil.addColorStop(0.55, `rgba(${Math.round(sr)},${Math.round(sg)},${Math.round(sb)},0.07)`);
  cosmosVeil.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = cosmosVeil;
  ctx.fillRect(0, 0, width, cosmosBottom);

  // Subtle distant ASCII stars near any of the 4 globes
  ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const starPalette = worldState.globes[0].palette.clouds;
  for (let i = 0; i < COSMOS_STARS.length; i++) {
    const star = COSMOS_STARS[i];
    const sx = overscanTopPx + star.u * viewportW;
    const sy = overscanTopPx + star.v * viewportH;
    let nearAny = false;
    for (let gIdx = 0; gIdx < centers.length; gIdx++) {
      const d = Math.hypot(sx - centers[gIdx].cx, sy - centers[gIdx].cy);
      if (d >= radii[gIdx] * 1.1 && d <= radii[gIdx] * 2.4) {
        nearAny = true;
        break;
      }
    }
    if (!nearAny) continue;
    const skyMask = sampleSkyMask(sx, sy);
    if (skyMask < 0.25) continue;
    const twinkle = animate ? 0.55 + 0.45 * Math.sin(timeSec * 1.8 + star.phase) : 0.75;
    ctx.globalAlpha = skyMask * 0.42 * twinkle;
    ctx.fillStyle = cachedRgba(starPalette[0], starPalette[1], starPalette[2]);
    ctx.fillText(star.glyph, sx, sy);
  }
  ctx.globalAlpha = 1;

  // Render all 4 globes & dancers (back-to-front by vertical depth, dragged globe always on top)
  ctx.font = `700 ${cellStep + 1}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const drawOrder: DancerId[] = ([0, 1, 2, 3] as DancerId[]).sort((a, b) => {
    const ga = worldState.globes[a];
    const gb = worldState.globes[b];
    if (ga.isDragging !== gb.isDragging) return ga.isDragging ? 1 : -1;
    return ga.v - gb.v;
  });

  for (const idx of drawOrder) {
    const globe = worldState.globes[idx];
    // Let the artwork recede behind the transport. A grabbed globe stays fully legible.
    const underPlayer = width < 761 || centers[idx].cx < width * .54;
    ctx.globalAlpha = globe.isDragging ? 1 : lerp(underPlayer ? .24 : .54, 1, worldState.screensaverBlend);
    renderSingleGlobe(ctx, globe, {
      cx: centers[idx].cx,
      cy: centers[idx].cy,
      radius: radii[idx],
      width,
      height,
      cellStep,
      animate,
      timeSec,
      glitchStrength,
      beatSwell,
      skyHarmRgb,
      sampleSkyMask,
    });

    renderAsciiGlobeDancer(ctx, {
      dancerId: idx,
      gender: globe.archetype,
      globeCx: centers[idx].cx,
      globeCy: centers[idx].cy,
      globeRadius: radii[idx],
      canvasWidth: width,
      canvasHeight: height,
      dt,
      timeSec,
      grooveBpm: profile.grooveBpm,
      animate,
      globeVelU: globe.vu,
      globeVelV: globe.vv,
      globeSpinSpeed: globe.spinSpeed,
      collisionGlow: globe.collisionGlow,
      isDragging: globe.isDragging,
      glitchStrength,
      audioLevel,
      palette: deriveDancerPalette(globe.palette, globe.archetype),
    });
  }

  ctx.restore();
}

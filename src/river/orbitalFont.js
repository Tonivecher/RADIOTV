// Bespoke geometric broadcast typeface ("TONI ORBITAL" v2) built from raw SVG
// path outlines for the Panorama sphere marquee. Zero system/stock font fallback.
//
// Construction grid:
//   capHeight = 100 (y: 0..100)
//   optical overshoot for rounds = 2.6
//   vertical stem = 17.5, horizontal bar = 14.5 (optical compensation ~17% thinner)
//   signature details: 45 deg signal bevels, uniform acoustic stencil gaps (>= 6.8),
//   floating rounded signal capsules in A/E/H, and a bold diamond-node domain dot.

const CAP = 100;
const OV = 2.6;

export const ORBITAL_GLYPHS = {
  R: {
    w: 78,
    paths: [
      // Vertical stem
      'M0 0 H17.5 V100 H0 Z',
      // Detached open-counter upper bowl (stencil gap = 7.0)
      'M24.5 0 H49.5 C67.5 0 76.5 11.4 76.5 28.4 C76.5 45.4 67.5 56.2 49.5 56.2 H24.5 V41.7 H47 C55.6 41.7 59 36.8 59 28.4 C59 20 55.6 14.5 47 14.5 H24.5 Z',
      // Clean beveled diagonal leg separated by uniform 6.8 gap
      'M34.5 63 H54.2 L78 100 H57.8 L38.5 68.5 H34.5 Z',
    ],
  },
  A: {
    w: 84,
    paths: [
      // Crisp symmetric arch legs meeting cleanly at a flat apex pad
      'M0 100 L31.5 0 H52.5 L84 100 H64.8 L42 23.2 L19.2 100 Z',
      // Signature floating broadcast capsule crossbar (detached inside legs)
      'M29 66.5 H55 A7.25 7.25 0 0 1 55 81 H29 A7.25 7.25 0 0 1 29 66.5 Z',
    ],
  },
  D: {
    w: 79,
    paths: [
      // Vertical stem
      'M0 0 H17.5 V100 H0 Z',
      // Detached monumental arc (stencil gap = 7.0)
      'M24.5 0 H42.5 C66 0 79 16.5 79 50 C79 83.5 66 100 42.5 100 H24.5 V85.5 H41.2 C54.8 85.5 61.2 74.2 61.2 50 C61.2 25.8 54.8 14.5 41.2 14.5 H24.5 Z',
    ],
  },
  I: {
    w: 20,
    paths: [
      // Architectural broadcast pillar
      'M1.25 0 H18.75 V100 H1.25 Z',
    ],
  },
  O: {
    w: 84,
    paths: [
      // Superellipse ring with optical overshoot (+/-2.6)
      'M42 -2.6 C69.5 -2.6 84 14.5 84 50 C84 85.5 69.5 102.6 42 102.6 C14.5 102.6 0 85.5 0 50 C0 14.5 14.5 -2.6 42 -2.6 Z M42 12.2 C25.2 12.2 17.8 24.4 17.8 50 C17.8 75.6 25.2 87.8 42 87.8 C58.8 87.8 66.2 75.6 66.2 50 C66.2 24.4 58.8 12.2 42 12.2 Z',
    ],
  },
  T: {
    w: 76,
    paths: [
      // Wide crossbar with 30 deg beveled outer ends
      'M0 0 H76 L70.6 14.5 H5.4 Z',
      // Detached vertical pillar (gap = 7.0)
      'M29.25 21.5 H46.75 V100 H29.25 Z',
    ],
  },
  N: {
    w: 86,
    paths: [
      // Continuous solid diagonal join so N never collapses into III at small sizes
      'M0 0 H19.2 L68.5 72.5 V0 H86 V100 H66.8 L17.5 27.5 V100 H0 Z',
    ],
  },
  V: {
    w: 82,
    paths: [
      // Open high-aperture V with flat optical pad at bottom
      'M0 0 H19.8 L41 74 L62.2 0 H82 L50.8 100 H31.2 Z',
    ],
  },
  E: {
    w: 68,
    paths: [
      // Left spine
      'M0 0 H17.5 V100 H0 Z',
      // Top bar with subtle right bevel
      'M24.5 0 H68 L62.8 14.5 H24.5 Z',
      // Signature floating pulse capsule
      'M24.5 42.75 H51 A7.25 7.25 0 0 1 51 57.25 H24.5 A7.25 7.25 0 0 1 24.5 42.75 Z',
      // Bottom bar
      'M24.5 85.5 H68 V100 H24.5 Z',
    ],
  },
  C: {
    w: 75,
    paths: [
      // Open superellipse with asymmetric beveled terminals & optical overshoot
      'M43.5 -2.6 C61.2 -2.6 71.2 5.4 74.8 18 L59.4 26 C56.8 17.5 51.2 12.2 42 12.2 C25.2 12.2 17.6 25.2 17.6 50 C17.6 74.8 25.2 87.8 42.4 87.8 C51.6 87.8 57.2 83 60 74.8 L75 82 C71.2 95 60.8 102.6 42.4 102.6 C14.5 102.6 0 85.5 0 50 C0 14.5 14.5 -2.6 43.5 -2.6 Z',
    ],
  },
  H: {
    w: 78,
    paths: [
      // Left stem
      'M0 0 H17.5 V100 H0 Z',
      // Right stem
      'M60.5 0 H78 V100 H60.5 Z',
      // Detached floating broadcast bridge capsule
      'M24.5 42.75 H53.5 A7.25 7.25 0 0 1 53.5 57.25 H24.5 A7.25 7.25 0 0 1 24.5 42.75 Z',
    ],
  },
  L: {
    w: 66,
    paths: [
      // Vertical stem
      'M0 0 H17.5 V100 H0 Z',
      // Detached lower bar with capsule tip
      'M24.5 85.5 H58.2 A7.25 7.25 0 0 1 58.2 100 H24.5 Z',
    ],
  },
  '.': {
    w: 28,
    paths: [
      // Bold diamond signal node so domain separators stay legible on curved 3D sphere
      'M14 70 L26.5 84.5 L14 99 L1.5 84.5 Z',
    ],
  },
  '0': {
    w: 78,
    paths: [
      // Superellipse numeral ring with optical overshoot (+/-2.6)
      'M39 -2.6 C65 -2.6 78 14.5 78 50 C78 85.5 65 102.6 39 102.6 C13 102.6 0 85.5 0 50 C0 14.5 13 -2.6 39 -2.6 Z M39 12.2 C23.2 12.2 17.5 24.4 17.5 50 C17.5 75.6 23.2 87.8 39 87.8 C54.8 87.8 60.5 75.6 60.5 50 C60.5 24.4 54.8 12.2 39 12.2 Z',
      // Detached 45 deg broadcast slash distinguishing numeral zero from letter O
      'M27 56.5 L45.5 38 L51 43.5 L32.5 62 Z',
    ],
  },
  '1': {
    w: 50,
    paths: [
      // Detached 45 deg signal pennant (stencil gap = 7.0)
      'M0 14.5 L14.5 0 H18.5 V14.5 L10 23 Z',
      // Vertical architectural stem (17.5)
      'M25.5 0 H43 V100 H25.5 Z',
    ],
  },
  '2': {
    w: 74,
    paths: [
      // Upper arch sweeping cleanly down to a beveled diagonal (7.0 gap above base bar)
      'M2.5 20 C6.2 5.4 18.5 -2.6 38 -2.6 C60.5 -2.6 74 9.5 74 28.5 C74 42.5 67.2 52.8 51.5 62.5 L26.5 78.5 H0 L41 49.5 C51.8 42.8 56.2 37.8 56.2 29 C56.2 17.8 49.4 12.2 37.5 12.2 C26.2 12.2 20.5 17.4 18.2 26.8 Z',
      // Detached beveled horizontal base bar (14.5)
      'M0 85.5 H74 L68.6 100 H0 Z',
    ],
  },
  '3': {
    w: 75,
    paths: [
      // Symmetrical double-bowl arc with beveled open terminals and rounded mid-capsule tip
      'M4 17.5 C8.5 4.8 20.5 -2.6 39 -2.6 C60.5 -2.6 74 8.6 74 26.2 C74 37.8 68.5 45.6 58.2 50 C69 54.4 74.5 62.6 74.5 74.2 C74.5 91.6 60.5 102.6 39 102.6 C19.5 102.6 7.2 94.8 3 81.5 L18 74.2 C20.8 83 27 87.8 38.6 87.8 C50.5 87.8 56.8 82.4 56.8 73.2 C56.8 63.8 51.8 58 41.2 57.2 H29.25 A7.25 7.25 0 0 1 29.25 42.75 H41.2 C51.2 42 56.2 36.2 56.2 27.2 C56.2 17.8 50.2 12.2 38.6 12.2 C27.2 12.2 21.4 16.8 18.8 25 Z',
    ],
  },
  M: {
    w: 98,
    paths: [
      // Left vertical stem (17.5)
      'M0 0 H17.5 V100 H0 Z',
      // Right vertical stem (17.5)
      'M80.5 0 H98 V100 H80.5 Z',
      // Detached central broadcast V-chevron (7.0 stencil gaps on both sides)
      'M24.5 0 H39.5 L49 46 L58.5 0 H73.5 L57 74 H41 Z',
    ],
  },
  P: {
    w: 76,
    paths: [
      // Vertical stem (17.5)
      'M0 0 H17.5 V100 H0 Z',
      // Detached upper bowl matching R geometry (stencil gap = 7.0)
      'M24.5 0 H49 C67 0 76 11.4 76 28.4 C76 45.4 67 56.2 49 56.2 H24.5 V41.7 H46.5 C55.2 41.7 58.6 36.8 58.6 28.4 C58.6 20 55.2 14.5 46.5 14.5 H24.5 Z',
    ],
  },
  '·': {
    w: 30,
    paths: [
      // Centered broadcast diamond separator node at y = 50
      'M15 35.5 L27.5 50 L15 64.5 L2.5 50 Z',
    ],
  },
  ' ': {
    w: 36,
    paths: [],
  },
};

// Optical pair kerning adjustments (in cap-height units) for even visual density.
export const ORBITAL_KERNING = {
  RA: -5,
  AD: 1,
  DI: 2,
  IO: 0,
  'O.': -1,
  '.T': -4,
  TO: -4,
  ON: 1,
  NI: 3,
  IV: -1,
  VE: -2,
  EC: -1,
  CH: 1,
  HE: 1,
  ER: 2,
  'R.': -3,
  '.O': -2,
  NL: 2,
  LI: 3,
  IN: 3,
  NE: 1,
  AV: -4,
  '01': -1,
  '02': -1,
  '03': -1,
  MA: -2,
  AI: 2,
  DE: 1,
  EE: 1,
  EP: 1,
  PT: -3,
  TE: -2,
  ' ·': -4,
  '· ': -4,
};

export const MARQUEE_TEXT = 'RADIO.TONIVECHER.ONLINE';
export const STATION_MARQUEE_LABELS = ['CH 01 · MAIN', 'CH 02 · DEEP', 'CH 03 · DEEPTECH'];

/** Measure total wordmark width in cap-height units with custom tracking & kerning. */
export function measureOrbital(text, tracking = 12.5) {
  let x = 0;
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const glyph = ORBITAL_GLYPHS[ch];
    if (!glyph) {
      x += 34;
      continue;
    }
    x += glyph.w;
    if (i < chars.length - 1) {
      const next = chars[i + 1];
      x += tracking + (ORBITAL_KERNING[ch + next] ?? 0);
    }
  }
  return x;
}

/** Draw the bespoke wordmark into a 2D context at (x, y) with given cap height. */
export function drawOrbitalText(ctx, text, x, y, capHeight, { tracking = 12.5, fill = '#fff' } = {}) {
  const scale = capHeight / CAP;
  let cursor = x;
  ctx.save();
  ctx.fillStyle = fill;
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const glyph = ORBITAL_GLYPHS[ch];
    if (!glyph) {
      cursor += 34 * scale;
      continue;
    }
    ctx.save();
    ctx.translate(cursor, y);
    ctx.scale(scale, scale);
    for (const d of glyph.paths) {
      const path = new Path2D(d);
      ctx.fill(path, 'evenodd');
    }
    ctx.restore();
    cursor += glyph.w * scale;
    if (i < chars.length - 1) {
      const next = chars[i + 1];
      cursor += (tracking + (ORBITAL_KERNING[ch + next] ?? 0)) * scale;
    }
  }
  ctx.restore();
  return cursor - x;
}

export { OV as ORBITAL_OVERSHOOT };

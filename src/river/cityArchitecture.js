// Detail has its own sequence. Adding a shutter must not move any building,
// traffic lane or navigation light in the original city generator.
function sequence(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

export function paintFrontage(g, rect) {
  const rand = sequence(7331);
  // One 32 px cell per floor and bay. The last row is shared with the
  // landmarks, so reserve the two outer columns for their glazing.
  for (let style = 0; style < 4; style++) {
    g.save();
    g.translate(style * 512, 1536);
    const modern = style === 3, loft = style === 1;
    for (let y = 0; y < 512; y += 32) {
      const wall = 163 + rand() * 20;
      const occupied = .14 + rand() * .28;
      for (let x = 0; x < 512; x += 32) {
        const a = [8, 4, 9, 2][style], w = 32 - 2 * a;
        const l = x + a, t = y + (modern ? 2 : 5);
        const h = modern ? 26 : 21;
        const glow = rand() < occupied ? 95 + rand() * 160 : 0;
        const glass = 98 + 111 * rand();
        rect(x, y, 32, 32, wall + 8 * rand());
        if (loft) {
          for (let i = 0; i < 8; i++) {
            rect(x, y + 4 * i, 32, 1, 142);
            rect(x + (i % 2 ? 3 : 26), y + 4 * i, 1, 4, 148);
          }
        } else {
          rect(x, y, 32, 3, modern ? 49 : 137);
          rect(x, y + 29, 32, 1, 94);
          rect(x, y + 30, 32, 2, 219);
        }
        // Stone reveal, underside shadow, deep pointing and a pale sill.
        rect(l - 2, t - 2, w + 4, h + 5, modern ? 55 : 117);
        rect(l - 2, t - 2, w + 4, 2, loft ? 186 : 224);
        rect(l - 1, t - 1, w + 2, h + 2, 20);
        rect(l, t, w, h, 5, glass, glow);
        rect(l, t, w, 4, 2, glass * .52, glow * .56);
        rect(l, t + h - 5, w, 5, 9, glass * .72, glow * .37);
        if (rand() < .53) {
          // A blind drawn from the top or a curtain at one side.
          if (rand() < .52) rect(l, t, w, 3 + Math.floor(8 * rand()), 93, 26, glow * .34);
          else rect(l + (rand() < .5 ? 0 : w - 4), t, 4, h, 76, 25, glow * .67);
        }
        if (loft) {
          for (let i = 0; i < 4; i++) {
            rect(l, t + i, 5 - i, 1, 82);
            rect(l + w - 5 + i, t + i, 5 - i, 1, 82);
          }
          rect(l + 6, t, 1, h, 40);
          rect(l + w - 7, t, 1, h, 40);
        }
        if (style === 2) {
          rect(x + 2, t, 5, h, 53);
          rect(l + w + 2, t, 5, h, 53);
        }
        rect(x + 15, t, modern ? 2 : 1, h, loft || modern ? 42 : 127);
        rect(l, t + 6, w, 1, modern || loft ? 42 : 143);
        if (!modern) rect(l - 2, t + h + 1, w + 4, 2, 239);
      }
    }
    g.restore();
  }

  // Four different branch structures in the former third copy of inland
  // masonry. Red is diffuse exposure, green is sun and blue is coverage.
  // Bake through to the twig tips once, then use the same mip chain as glass.
  for (let k = 0; k < 4; k++) {
    g.save();
    g.translate((k % 2) * 256, 1024 + Math.floor(k / 2) * 256);
    rect(0, 0, 256, 256, 0);
    const limb = (x, y, dx, dy, size, depth) => {
      const n = Math.ceil(Math.hypot(dx, dy) / size);
      for (let i = 0; i <= n; i++) rect(x + dx * i / n, y + dy * i / n, size, size, 47, 21, 255);
      x += dx;
      y += dy;
      if (depth) {
        for (const dir of [-1, 1]) {
          limb(x, y, dx * .5 + dir * (12 + rand() * 25) * depth / 3,
            dy * (.5 + rand() * .43), size * .72, depth - 1);
        }
      } else {
        for (let j = 0; j < 5; j++) {
          const cx = x + rand() * 34 - 17, cy = y + rand() * 31 - 17;
          const shade = .39 + rand() * .48;
          for (let i = 0; i < 55; i++) {
            const a = rand() * Math.PI * 2, r = 22 * Math.sqrt(rand());
            const u = cx + Math.cos(a) * r, v = cy + Math.sin(a) * r;
            const size = 2 + rand() * 6;
            if (u < 6 || v < 5 || u > 242 || v > 241) continue;
            const sun = Math.max(0, shade + (cy - v) * .023 + rand() * .35 - .27);
            rect(u, v, size, size * .76, 43 + 133 * sun, 195 * sun, 255);
          }
        }
      }
    };
    for (let i = -1; i <= 1; i++) limb(125, 244, i * (25 + 13 * rand()), i ? -36 : -62, 5, 3);
    g.restore();
  }
}

const iron = [.092, .106, .12, .035, 0, 11];
const stone = [.87, .78, .62, .08];
const shadow = [.165, .132, .114, .01];
const zinc = [.20, .265, .31, .035, -4];
const fabrics = [[.57, .086, .046], [.03, .226, .195], [.71, .414, .185], [.046, .121, .18]];

// Local axes run right, up and out towards the river on BOTH banks.
// Everything emitted here belongs to the house's existing visibility lot.
export function frontageDetails(face, x, y, z, w, h, d, style) {
  const dir = -Math.sign(z), half = w / 2;
  const p = (u, v, out) => [x + dir * u, y + v, z + dir * (d / 2 + out)];
  const panel = (mat, l, r, a, b, depth, top = depth) =>
    face(mat, p(l, a, depth), p(r, a, depth), p(r, b, top), p(l, b, top));
  const ledge = (l, r, level, deep, mat) => {
    panel(shadow, l, r, level - .44, level, .09);
    panel(mat, l, r, level - .19, level + .06, deep);
    face(mat, p(l, level + .06, deep), p(r, level + .06, deep),
      p(r, level + .06, -.06), p(l, level + .06, -.06));
  };
  const id = Math.floor(Math.abs(x * 1.67));
  const trim = style === 3 ? zinc : stone;
  ledge(-half - .28, half + .28, h - .18, .64, trim);
  const levels = Math.round(h / 3.6);
  if (levels >= 3) {
    for (const u of [-half, half - .55]) panel(trim, u, u + .55, 4.48, h - .4, .18);
    // Project the slabs and return the rail around both ends. The iron
    // pattern is resolved in metres in the shader, even on an oblique pass.
    for (let i = 2; i < levels; i++) {
      if (style !== 3 && i !== 2 && i !== levels - 1) continue;
      const level = i * h / levels + .31;
      const span = (style === 3 || i === 2 ? .93 : .57) * half;
      ledge(-span, span, level, 1.34, trim);
      panel(iron, -span, span, level, level + 1.08, 1.32);
      for (const u of [-span, span]) {
        const a = u > 0 ? 1.32 : 0, b = 1.32 - a;
        face(iron, p(u, level, a), p(u, level, b), p(u, level + 1.08, b), p(u, level + 1.08, a));
      }
    }
  }
  const stalls = Math.max(2, Math.round(w / 8));
  for (let i = 0; i < stalls; i++) {
    if ((i + id) % 4 === 3) continue;
    const l = (i / stalls - .5) * (w - .58) + .27, r = l + (w - .58) / stalls - .54;
    const canvas = [...fabrics[(id + Math.floor(i / 3)) % fabrics.length], .145, id % 3, 12];
    const top = Math.min(h * .58, 4.06) - .08;
    panel(canvas, l, r, top - .8, top, 2.45, .16);
    panel(canvas, l, r, top - 1.1, top - .8, 2.45);
    face(canvas, p(l, top - .8, .16), p(l, top - .8, 2.45), p(l, top, .16));
    face(canvas, p(r, top - .8, 2.45), p(r, top - .8, .16), p(r, top, .16));
  }
  // Alternate a recessed arcade and projected limestone piers. Returns
  // and shadow lines keep the facade legible from along the street.
  if (levels >= 3 && style !== 3) {
    for (let i = 1; i < stalls; i++) {
      const u = (i / stalls - .5) * (w - .58);
      if (i % 2 !== 0 && style !== 1) continue;
      const stonework = style === 1 ? [.51, .237, .149, .085] : trim;
      const a = 4.46, b = h - .6;
      panel(shadow, u - .56, u + .56, a, b, .053);
      panel(stonework, u - .31, u + .31, a, b, .37);
      for (const sign of [-1, 1]) {
        const v = u + sign * .31;
        const near = sign > 0 ? .37 : 0, far = .37 - near;
        face(stonework, p(v, a, near), p(v, a, far), p(v, b, far), p(v, b, near));
      }
      panel(stone, u - .45, u + .45, b - .43, b, .45);
    }
  }
  if (w > 22 && id % 2 && Math.abs(z) - d / 2 > 202) {
    // A pair of cafe parasols with tables between the shops and the alley.
    const cloth = [...fabrics[id % 4], .14];
    for (const u of [-.21 * w, .21 * w]) {
      const rim = (i, r, v) => p(u + r * Math.cos(i * Math.PI / 4), v, 4.95 - r * Math.sin(i * Math.PI / 4));
      for (let i = 0; i < 8; i++) {
        const fabric = i % 2 && id % 3 ? [.91, .81, .61, .19] : cloth;
        face(fabric, rim(i, 2.12, 2.49), rim(i + 1, 2.12, 2.49), p(u, 3.27, 4.95));
        face(fabric, rim(i, 2.12, 2.24), rim(i + 1, 2.12, 2.24),
          rim(i + 1, 2.12, 2.49), rim(i, 2.12, 2.49));
      }
      panel(zinc, u - .084, u + .084, 0, 3.19, 4.95);
      panel(stone, u - .93, u + .93, .69, .86, 5.57);
      for (const chair of [-1.17, 1.17]) panel(zinc, u + chair - .24, u + chair + .24, .08, 1.04, 5.17);
    }
    panel(iron, -half + .63, half - .63, .04, 1.12, 7.18);
  }
  if (w > 24 && h > 16 && id % 3 === 1 && style !== 3) {
    lantern(face, x + dir * (half - 4.1), y + h, z + dir * (d / 2 - 4.1), 3.63, 9.2 + id % 4);
  }
  if (style === 1 || style === 3) {
    panel(iron, -half, half, h, h + 1.22, 0);
    return;
  }
  // Slate dormers intersect the pitched roof. Their cheeks shade the glazing.
  const peak = Math.min(4.1, d * .19);
  const count = Math.max(1, Math.floor(w / 6));
  for (let j = 0; j < count; j++) {
    const u = (j - (count - 1) / 2) * (w * .68 / count);
    const a = h + .42, b = h + 2.32, out = -d * .12;
    panel(trim, u - 1.18, u + 1.18, a, b, out);
    panel([.096, .147, .18, (id + j) % 4 === 0 ? 1.21 : .012], u - .79, u + .79, b - 1.33, b - .17, out + .09);
    for (const sign of [-1, 1]) {
      const v = u + sign * 1.18;
      const corners = [p(v, a, out), p(v, b, out), p(v, b, -d * .41)];
      face(zinc, ...(sign > 0 ? corners.reverse() : corners));
    }
    face(zinc, p(u - 1.34, b, out + .2), p(u + 1.34, b, out + .2),
      p(u + 1.34, h + peak - .18, -d * .5), p(u - 1.34, h + peak - .18, -d * .5));
  }
}

export function avenueTree(face, x, base, z, height, radius, variant) {
  const trunk = [.17, .124, .091, .022];
  const leaf = [[.214, .308, .127], [.16, .278, .161], [.271, .351, .115], [.115, .216, .139]][variant % 4];
  const bank = -Math.sign(z);
  for (const angle of [0, Math.PI * .5, Math.PI, Math.PI * 1.5]) {
    const p = (u, v) => [x + u * Math.cos(angle), base + v, z + u * Math.sin(angle)];
    face(trunk, p(-.2, 0), p(.2, 0), p(.095, height * .56), p(-.095, height * .56));
  }
  for (const angle of [-.95, .95, 0]) {
    const p = (u, v) => [x + bank * Math.cos(angle) * u, base + v, z + Math.sin(angle) * u];
    const top = angle === 0 ? height : height * .89;
    const bottom = height * .19;
    face([...leaf, .01, (variant + (angle === 0 ? 0 : 1)) % 4, 10],
      p(-radius, bottom), p(radius, bottom), p(radius, top), p(-radius, top));
  }
}

// Upper storeys sit inside the existing footprint. A chamfered floor plate,
// changes in setback and a sloping crown break up the repeating office roofs.
export function highrise(face, x, y, z, w, h, d, style, maxHeight) {
  const rand = sequence(Math.floor((x + 2500) * 973 + (z + 2200) * 611));
  const phase = rand();
  if (h < 28 || phase < .62 || w < 19 || d < 17) return;
  const height = Math.min(maxHeight - h, (h * .52 + 6) * (.6 + rand() * 1.94));
  if (height < 14) return;
  const glass = [[.50, .46, .42], [.28, .42, .52], [.215, .32, .35], [.61, .57, .51]][style];
  const cladding = [...glass, phase, style, 13];
  const band = [...glass.map(c => c * 1.16), .17, -4];
  const line = [1, .77, .44, .68];
  const bevel = style === 1 ? .57 : style === 2 ? .27 : 0;
  let previous;
  const ring = (level, scale, slope = 0) => {
    const corners = [];
    for (const [u, v] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      const p = (a, b) => [x + a * w * scale / 2, y + h + level + a * slope, z + b * d * scale / 2];
      if (!bevel) corners.push(p(u, v));
      else if (u * v < 0) corners.push(p(u, v * (1 - bevel)), p(u * (1 - bevel), v));
      else corners.push(p(u * (1 - bevel), v), p(u, v * (1 - bevel)));
    }
    return corners;
  };
  const course = (mat, level, scale, slope) => {
    const next = ring(level, scale, slope);
    for (let i = 0; i < next.length; i++) {
      const j = (i + 1) % next.length;
      face(mat, previous[i], previous[j], next[j], next[i]);
    }
    previous = next;
  };
  // Start below the first parapet, with no cracks at the footprint.
  previous = ring(-.42, .88);
  const tilt = style === 2 ? height * (phase > .81 ? .118 : -.145) : 0;
  if (style === 0 || style === 3) {
    course(cladding, height * .64, .88);
    course(band, height * .64 + 1.4, .88);
    course(zinc, height * .64 + 1.4, .66);
    course(cladding, height, .66);
  } else course(cladding, height, style === 1 ? .71 : .88, tilt);
  const size = style === 1 ? .71 : style === 2 ? .88 : .66;
  course(phase > .77 ? line : band, height + .74, size, tilt);
  course(zinc, height + 1.6, size, tilt);
  for (let i = 1; i < previous.length - 1; i++) face(zinc, previous[0], previous[i], previous[i + 1]);
}

// Both streets fit in the remaining three atlas tiles. Each footprint stores
// occluder height, ambient contact and warm spill from the shop windows.
// Periodic padding lets both banks shade continuously at the coordinate wrap.
export function paintStreets(canvas, plots) {
  const g = canvas.getContext('2d', { alpha: false });
  g.fillStyle = 'black';
  g.fillRect(512, 1024, 1536, 512);
  for (const [x, z, w, h, d, shop] of plots) {
    const center = 1036 + (z > 0 ? 256 : 0) + (Math.abs(z) - 170) * 1.65;
    const rect = (u, a, b, depth, red, green, blue) => {
      const l = Math.max(-8, (u - b / 2) * 1520 / 1664);
      const r = Math.min(1528, (u + b / 2) * 1520 / 1664);
      if (r <= l) return;
      g.fillStyle = 'rgb(' + red + ',' + green + ',' + blue + ')';
      g.fillRect(520 + l, center + 1.65 * (a - depth / 2), r - l, depth * 1.65);
    };
    for (const u of [x, x + 1664, x - 1664]) {
      if (u < -60 || u > 1724) continue;
      for (let j = 5; j > 0; j--) {
        const fade = 6 - j;
        rect(u, 0, w + j * 2, d + j * 2, 0, 29 * fade, 0);
        if (shop) rect(u, -d / 2, w - .8 + j, 3 * j, 0, 20 * fade, 48 * fade);
      }
      rect(u, 0, w, d, Math.min(255, Math.round(h * 4)), 235, 0);
    }
  }
}

export function balustrade(face, bank, y, l, r) {
  const z = bank * 170.28;
  const a = bank === 1 ? r : l, b = l + r - a;
  face([...iron.slice(0, 4), 1, 11], [a, y, z], [b, y, z], [b, y + 1.14, z], [a, y + 1.14, z]);
}

// Small metal and limestone roof lanterns on selected corner buildings.
function lantern(face, x, y, z, radius, tall) {
  const sides = 8, brass = [.72, .485, .206, .41, -4];
  const point = (i, r, level) => {
    const angle = (i + .5) * 2 * Math.PI / sides;
    return [x + Math.sin(angle) * r * radius, y + level, z + Math.cos(angle) * r * radius];
  };
  const course = (mat, r, R, a, b) => {
    for (let i = 0; i < sides; i++) {
      face(mat, point(i, r, a), point(i + 1, r, a), point(i + 1, R, b), point(i, R, b));
    }
  };
  course(stone, 1, 1, -1.5, 3.65);
  course([.09, .125, .168, .18], .98, .98, 3.65, 5.57);
  course(brass, .98, 1.12, 5.57, 5.94);
  course(zinc, 1.12, .78, 5.94, 8.19);
  course(zinc, .78, .14, 8.19, tall);
  for (let i = 0; i < sides; i++) {
    face(brass, point(i, .14, tall), point(i + 1, .14, tall), [x, y + tall + 2.45, z]);
    face(stone, point(i, 1.01, 3.62), point(i + .17, 1.01, 3.62),
      point(i + .17, 1.01, 5.7), point(i, 1.01, 5.7));
  }
}

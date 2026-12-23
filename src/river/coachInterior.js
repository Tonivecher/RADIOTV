// The panes project 2.6 x 1.8 m of the cabin. The seat tracks and figure
// anchors below share that coordinate system with the body UVs.
const px = 512 / 2.6;
const py = 256 / 1.8;
const floor = 1.45;
const cushion = floor + 0.47;
const seatUnitsPerMetre = 200;
const armrestAboveCushion = .22;
const ceilingMount = 46;

// x (metres), gaze, posture, hair, skin, garment, build.
const bays = [
  [[-.36, .86, -.08, 'crop', 0, 0, 1], [.43, -.35, .15, 'bob', 1, 1, .95]],
  [[-.48, -.92, .13, 'bun', 2, 2, .95], [.44, .46, -.09, 'part', 1, 0, 1.03]],
  [[.36, .12, .02, 'crop', 2, 3, 1.08]],
  [[-.49, .96, .19, 'part', 1, 4, 1.06], [.38, -.91, -.12, 'bob', 0, 2, .93]],
  [[-.34, -.19, -.04, 'bun', 1, 1, 1.02]],
  [[-.49, -.62, -.16, 'crop', 0, 2, .94], [.37, .88, .04, 'part', 2, 3, 1.02]],
  [[-.36, -.76, -.04, 'crop', 0, 4, 1.06]],
  [[.36, .64, .09, 'bun', 2, 1, .97]],
];
const skins = [[188, 132, 101], [217, 168, 136], [146, 98, 75]];
const hairColors = { crop: [64, 51, 46], part: [102, 74, 51], bob: [90, 62, 46], bun: [58, 45, 40] };
const clothes = [[69, 92, 113], [125, 79, 68], [101, 114, 94], [137, 130, 113], [81, 80, 103]];
function ink(rgb, light, alpha = 1) {
  const values = rgb.map((value, i) => {
    const channel = Math.round(value * light + (light - 1) * (i === 0 ? 23 : 8));
    return Math.max(0, Math.min(255, channel));
  });
  return `rgba(${values.join(',')},${alpha})`;
}

export function paintCoachInterior(g, rounded, roundedPath, portraits) {
  let frame = 0;
  function linear(x0, y0, x1, y1, stops) {
    const grad = g.createLinearGradient(x0, y0, x1, y1);
    for (const [at, color] of stops) grad.addColorStop(at, color);
    return grad;
  }
  function glow(x, y, radius, stops) {
    const grad = g.createRadialGradient(x, y, 0, x, y, radius);
    for (const [at, color] of stops) grad.addColorStop(at, color);
    return grad;
  }
  function rect(color, x, y, w, h) {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  }
  const vertical = (y, h, ...colors) =>
    linear(0, y, 0, y + h, colors.map((color, i) => [i / (colors.length - 1), color]));
  function fill(color, outline) {
    g.fillStyle = color;
    g.fill(new Path2D(outline));
  }
  function stroke(color, width, outline) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.stroke(new Path2D(outline));
  }
  function trim(x, y, w, h) {
    const edge = linear(x, 0, x + w, 0, [[0, '#403b38'], [.28, '#a9957d'], [.52, '#d4c6a9'], [.66, '#8e8175'], [1, '#4d4644']]);
    rounded(edge, x, y, w, h, w * .5);
    rect(vertical(y, h, '#edd3a54c', '#34384040', '#252730ad'), x + w * .18, y + 3, w * .64, h - 6);
  }

  function wall(k) {
    const doors = k === 3;
    rect(vertical(20, 236, '#594d44', '#bead95', '#a0988b', '#656770', '#454a53'), 0, 0, 512, 256);
    fill(vertical(48, 57, '#9d8b73', '#bbab91', '#726b62'), 'M0 50 L512 56 V104 L0 98 Z');
    const start = [21, 129, -61, 58][k];
    const spacing = doors ? 217 : 407;
    const w = doors ? 158 : 319;
    for (let x = start - spacing; x < 512; x += spacing) {
      const y = doors ? 93 : 105;
      const h = doors ? 137 : 114;
      rounded('#4b4648', x - 4, y - 3, w + 8, h + 8, 15);
      rounded(vertical(y, h, '#a89f91', '#6e665d', '#938779'), x, y, w, h, 12);
      rounded(linear(x, y, x + w * .32, y + h, [[0, '#555b62'], [.4, '#69747a'], [.74, '#48545d'], [1, '#373f4a']]),
        x + 5, y + 5, w - 10, h - 11, 9);
      g.save();
      roundedPath(x + 5, y + 5, w - 10, h - 11, 9);
      g.clip();
      const bank = y + 71 - k * 5;
      const skyline = vertical(bank - 31, 83, '#3a434c0a', '#35455241', '#2f39434f');
      fill(skyline, `M${x} ${bank + 4} l23 -4 12 -9 36 -1 0 7 28 1 11 -9 43 -2 16 15 23 -4 4 -8 45 4 41 -8 39 5 0 72 H${x}Z`);
      stroke('#ddd0b927', 2, `M${x + 2} ${y + 22} l${w} 7`);
      rect('#21252c4e', x + 3, y + 25, w, 3);
      // The centre divider ends inside the outer sash at both ends.
      if (!doors) trim(x + w * (.32 + .15 * k), y, 5, h);
      g.restore();
      rect('#e3d3ad60', x + 12, y + h - 4, w - 24, 2);
    }
    const lampStarts = [[-46, 187, 412], [12, 271], [-126, 112, 338], [-48, 142, 344]][k];
    for (const [j, x] of lampStarts.entries()) {
      const y = 55 + (k + j) % 3 * 4;
      const w = doors ? 102 : 148 + (k + j) % 3 * 18;
      g.save();
      g.translate(x + w * .5, y + 26);
      g.scale(1.47, 1);
      const pool = glow(0, 0, 102, [[0, '#ffe6ad7d'], [.49, '#f2d5a840'], [1, '#f2d5a800']]);
      rect(pool, -105, -58, 210, 161);
      g.restore();
      rounded('#756b5a', x - 2, y - 2, w + 4, 12, 4);
      rounded(vertical(y, 8, '#f2e7cb', '#fff4d7', '#cfbc97'), x, y, w, 8, 3);
    }
    if (!doors) {
      for (const x of [98 + 24 * k, 349 - 28 * k]) {
        rounded('#aa9f88', x, 87, 30, 12, 2);
        rect('#555b61', x + 4, 90, 22, 3);
        rect('#e3dbbd', x + 4, 95, 18, 1);
      }
    }
  }

  // Draw from the seat track upward. A chair back is offset behind each
  // rider's hips; the head can turn independently of the shoulders.
  function seat(x, facing, k) {
    g.save();
    g.translate(256 + x * px, 128 - (cushion - 2.826) * py);
    g.scale(facing * px / seatUnitsPerMetre, py / seatUnitsPerMetre);
    const fabric = k % 3 ? [64, 84, 96] : [82, 98, 103];
    fill(vertical(-113, 141, '#68605a', '#414043', '#22252c'), 'M-48 38 L-44 -96 Q-43 -112 -29 -114 Q-12 -115 -9 -101 L-2 -37 Q2 -18 13 -15 L59 -11 Q70 -8 67 5 Q64 17 45 19 L-21 17 L-26 67 H-36 L-36 19 Z');
    fill(linear(-44, -102, 53, 12, [[0, ink(fabric, 1.42)], [.42, ink(fabric, .94)], [1, ink(fabric, .56)]]), 'M-43 -99 Q-37 -111 -26 -108 Q-16 -107 -14 -96 L-7 -35 Q-6 -15 12 -11 L54 -9 Q64 -9 63 0 Q62 10 46 12 L-25 10 Q-36 8 -38 -4 Z');
    stroke('#dcc6a272', 1.45, 'M-40 -98 Q-35 -108 -28 -105 M-34 -80 L-28 -27 Q-26 -13 -14 -9');
    stroke('#273039af', 2.6, 'M-30 -81 L-23 -29 Q-21 -22 -12 -18');
    stroke('#8e816b90', 2, 'M-13 12 Q19 16 54 12');
    // At elbow height, cantilevered from the back shell toward the cushion.
    g.translate(0, -armrestAboveCushion * seatUnitsPerMetre);
    fill(vertical(0, 21, '#a8a39a', '#666866', '#41444a'),
      'M-28 1 Q-26 -1 -20 0 L32 1 Q39 1 39 5 Q38 9 32 10 L-9 10 Q-14 10 -16 16 L-22 21 L-29 17Z');
    stroke('#b9b1a074', 1.35, 'M-24 2 Q-19 1 -12 2 L30 3');
    g.restore();
  }

  function head(gaze, cut, skin) {
    const hair = hairColors[cut];
    const profile = Math.abs(gaze) > .71;
    const back = Math.abs(gaze) < .24;
    const skull = profile
      ? 'M-18 17 C-24 9 -27 1 -25 -11 C-23 -29 -7 -37 8 -32 C19 -29 23 -18 23 -11 Q21 -7 24 -3 L27 1 Q29 4 25 6 L23 6 Q23 9 25 10 L23 13 Q24 17 21 19 Q17 22 10 22 Q6 27 9 34 Q3 40 -10 36 Q-14 34 -12 29 Q-11 23 -18 17Z'
      : 'M-20 17 C-29 5 -27 -14 -19 -25 C-10 -38 12 -36 21 -27 C25 -22 26 -16 25 -10 Q28 -5 26 -2 L24 1 Q25 12 19 16 Q15 23 9 23 Q7 28 10 34 Q5 42 -11 37 Q-15 35 -13 29 Q-12 24 -20 17Z';
    fill(linear(11, -24, -12, 31, [[0, ink(skin, 1.16)], [.42, ink(skin, .98)], [.69, ink(skin, .73)], [1, ink(skin, .72)]]), skull);
    g.save();
    g.clip(new Path2D(skull));
    rect(glow(12, -16, 29, [[0, ink(skin, 1.31, .68)], [.52, ink(skin, 1.12, .34)], [1, ink(skin, 1, 0)]]), -27, -36, 57, 63);
    rect(glow(10, -1, 16, [[0, '#bb765655'], [1, '#bb765600']]), -11, -17, 40, 35);
    rect(glow(-10, 9, 21, [[0, ink(skin, .51, .54)], [1, ink(skin, .74, 0)]]), -32, -15, 54, 46);
    fill(vertical(10, 25, ink(skin, .58, .38), ink(skin, .60, .24), ink(skin, .64, 0)), profile
      ? 'M-13 5 Q-1 19 16 17 Q18 18 24 14 L22 25 Q10 26 8 35 L-19 35Z'
      : 'M-21 2 Q-6 21 9 17 Q20 13 24 7 Q24 18 14 23 L8 36 L-18 36Z');
    g.restore();
    if (!back) {
      const ear = profile ? -8 : -15;
      fill(ink(skin, .86), `M${ear - 5} -6 q8 -5 10 4 q1 9 -5 11 q-6 -1 -5 -15Z`);
      stroke(ink(skin, .57, .65), 1.3, `M${ear - 2} -4 q6 1 4 7`);
      stroke(ink(skin, 1.21, .65), 1.3, `M${ear - 4} -3 q0 6 3 8`);
      if (profile) {
        stroke(ink(skin, .48, .71), 1.55, 'M13 -11 Q17 -13 21 -10 M21 11 Q23 10 24 10 M23 6 L25 5');
        fill(ink(skin, .47, .77), 'M14 -6 Q17 -8 21 -6 Q18 -4 15 -5Z');
        stroke(ink(skin, 1.28, .7), 1.05, 'M22 -7 Q22 -2 26 2 M12 -1 Q15 -3 17 -2');
      } else {
        fill(ink(skin, .70, .44), 'M14 -13 Q19 -14 22 -10 L24 1 Q23 7 17 5 L20 2Z');
        stroke(ink(skin, .49, .63), 1.4, 'M4 -11 Q9 -13 14 -11 M12 12 Q17 12 20 10 M19 5 L22 4');
        fill(ink(skin, .43, .76), 'M5 -6 Q10 -9 14 -6 Q10 -5 9 -4Z M22 -7 Q24 -8 26 -7 L25 -5Z');
        stroke(ink(skin, 1.25, .67), 1.05, 'M16 -6 Q19 -1 19 3 M13 14 Q16 15 18 13');
      }
    }
    let outline;
    if (back) outline = 'M-20 13 C-27 9 -28 -3 -25 -17 C-23 -28 -15 -36 -3 -37 C8 -38 20 -33 25 -25 Q30 -15 26 -5 L25 5 Q23 6 21 12 L17 15 L14 22 Q6 24 2 21 L-4 23 Q-12 21 -15 16Z';
    else if (cut === 'bob') outline = 'M-23 23 Q-28 15 -28 -7 C-27 -25 -17 -36 -1 -37 Q18 -38 23 -23 L22 -15 Q16 -27 11 -23 Q0 -10 -4 -9 Q-8 0 -3 20 Q-10 26 -23 23Z';
    else if (cut === 'part') outline = 'M-22 14 C-27 6 -29 -7 -23 -22 Q-17 -36 0 -36 Q13 -38 22 -28 Q26 -23 23 -15 Q18 -23 10 -24 Q4 -18 -3 -12 L-7 -4 Q-12 -10 -16 -4 Q-18 4 -14 11 L-15 17Z';
    else outline = 'M-21 16 C-28 7 -30 -9 -24 -20 C-19 -31 -7 -37 6 -35 Q21 -35 24 -19 Q22 -15 17 -18 Q5 -21 -4 -12 L-7 -5 Q-12 -11 -17 -4 Q-18 4 -13 10 L-15 17Z';
    if (back) {
      fill(ink(skin, .88), 'M-24 -2 Q-30 -3 -27 4 Q-25 12 -21 12 L-19 6Z M23 -4 Q31 -5 28 4 Q26 11 22 11 L20 6Z');
    }
    if (cut === 'bun') {
      fill(glow(-31, -15, 20, [[0, ink(hair, 1.61)], [1, ink(hair, .54)]]), 'M-20 -15 Q-28 -27 -36 -20 Q-45 -16 -39 -6 Q-37 1 -29 1 Q-23 0 -21 -3Z');
      stroke(ink(hair, 1.5, .61), 1.3, 'M-37 -7 Q-39 -14 -34 -19 M-32 -4 Q-36 -9 -32 -16');
    }
    fill(glow(-3, -28, 54, [[0, ink(hair, 1.64)], [.38, ink(hair, 1.21)], [.8, ink(hair, .72)], [1, ink(hair, .53)]]), outline);
    g.save();
    g.clip(new Path2D(outline));
    for (let i = 0; i < 7; i++) {
      const x = -26 + i * 7.5;
      const y = i < 4 ? -15 - i * 4 : -29 + (i - 4) * 2;
      stroke(ink(hair, 1.82, i % 2 ? .39 : .23), 1.35, `M${x - 3} ${y + 12} Q${x - 5} ${y + 1} ${x + 8} ${y - 7}`);
    }
    stroke(ink(hair, .42, .62), 2.2, back ? 'M-22 5 Q-15 20 -3 20 M9 22 Q17 17 22 7' : 'M-21 1 Q-20 10 -15 15');
    g.restore();
  }

  function rider([x, gaze, lean, cut, tint, garment, scale], standing) {
    const skin = skins[tint], cloth = clothes[garment];
    const facing = Math.sign(gaze);
    g.save();
    g.translate(256 + x * px, 128 - ((standing ? 1.19 : cushion) - 2.826) * py);
    g.scale(facing * px * scale / 200, py * scale / 200);
    if (portraits) {
      // The sitting poses put the hip at .724 m. Match it to the cushion
      // before applying the same scale and facing as the drawn fallback.
      const pivot = standing ? 1.19 - floor : 0.724 - 0.105;
      g.drawImage(portraits, (frame % 4) * 384, Math.floor(frame / 4) * 512, 384, 512,
        -150, (pivot - 2) * 200, 300, 400);
      frame++;
      g.restore();
      return;
    }
    g.translate(standing ? 0 : 11, standing ? -176 : -22);
    g.rotate(lean * .64);
    fill(vertical(-52, 124, ink(cloth, 1), ink(cloth, .65), ink(cloth, .4)), 'M-30 -48 Q-12 -54 12 -44 Q27 -26 30 3 L29 40 Q23 65 54 65 L77 84 L70 102 L12 85 Q-8 85 -23 61 L-38 44 Q-47 10 -30 -48Z');
    if (!standing) {
      fill(vertical(5, 151, '#52545a', '#313943', '#242e36'), 'M-26 5 L28 3 Q31 24 57 31 Q88 37 83 63 L72 143 L52 147 L55 74 Q17 66 -21 44 Q-36 31 -26 5Z');
      stroke('#26282e8c', 2.6, 'M6 48 Q35 57 56 60 Q67 62 68 70');
    }
    fill(linear(-26, -98, 37, 45, [[0, ink(cloth, 1.37)], [.28, ink(cloth, 1.17)], [.62, ink(cloth, .91)], [1, ink(cloth, .55)]]),
      'M-45 19 Q-44 -5 -42 -43 C-41 -60 -33 -78 -21 -83 L-11 -92 Q-8 -95 3 -91 L17 -82 Q32 -75 35 -54 C37 -29 28 -12 37 11 Q9 23 -13 17 Q-27 23 -45 19Z');
    fill(ink(cloth, .62, .83), 'M-42 -38 Q-37 -57 -31 -60 Q-34 -25 -23 -17 Q-32 -5 -30 16 L-45 19Z');
    stroke(ink(cloth, 1.52, .65), 2.8, 'M-31 -73 Q-22 -84 -12 -86 M18 -76 Q26 -72 29 -64');
    stroke(ink(cloth, .62, .68), 2.3, 'M-26 -43 Q-19 -37 -21 -25 M-15 -16 Q4 -9 20 -13 M-8 2 Q12 6 23 1');
    stroke(ink(cloth, 1.2, .52), 1.25, 'M-22 -43 Q-15 -33 -16 -27 M-9 -13 Q2 -8 17 -10');
    fill(vertical(-103, 27, ink(skin, .73), ink(skin, .72), ink(skin, .67)),
      'M-17 -88 Q-12 -94 -15 -99 Q-5 -105 8 -101 Q8 -90 17 -86 Q9 -76 0 -77 Q-12 -79 -17 -88Z');
    if (garment === 0 || garment === 4) {
      fill(ink(cloth, .66), 'M-19 -87 L-12 -96 L0 -82 L9 -94 L23 -84 L18 -72 L3 -78 L-9 -71Z');
      stroke(ink(cloth, 1.26), 1.8, 'M-17 -87 L-9 -77 L0 -81 M10 -90 L18 -82');
    } else {
      stroke(ink(cloth, .54, .83), 4, 'M-15 -89 Q-7 -73 8 -77 L16 -84');
    }

    const arm = standing
      ? 'M-18 -69 Q-7 -70 0 -62 Q8 -49 3 -36 L18 -17 L10 -8 L-10 -22 Q-21 -31 -25 -47 Q-29 -62 -18 -69Z'
      : 'M-19 -68 Q-7 -72 0 -61 Q8 -47 4 -32 Q11 -24 34 -21 L41 -9 Q9 -4 -10 -16 Q-22 -24 -25 -44 Q-31 -60 -19 -68Z';
    fill(linear(-23, -53, 21, -32, [[0, ink(cloth, .74)], [.37, ink(cloth, 1.28)], [.76, ink(cloth, 1.07)], [1, ink(cloth, .8)]]), arm);
    stroke(ink(cloth, .58, .62), 1.8, standing ? 'M-5 -39 Q-1 -26 5 -24' : 'M-6 -38 Q-2 -24 11 -21');
    if (!standing && garment === 4) {
      fill(ink(skin, 1.03), 'M32 -20 Q40 -24 48 -22 L56 -17 Q59 -12 49 -11 L39 -10Z');
      fill('#363943', 'M44 -23 L58 -30 L64 -27 L50 -18Z');
      stroke('#9fabac9c', 1.5, 'M48 -23 L59 -28');
    }
    g.translate(-4 + lean * 26, standing ? -123 : -114);
    g.rotate(lean * 1.37);
    g.scale(cut === 'bob' ? .85 : .82, cut === 'part' ? .91 : .87);
    head(gaze, cut, skin);
    g.restore();
  }

  function interior(k) {
    const doors = k >= 6;
    if (!doors) {
      // The window-side chair rows are anchored to the raised saloon floor.
      // An empty chair keeps its back on the same seat track.
      const places = [[-.94, -1], [1.01, 1]];
      if (bays[k].length === 1) places.push([-.36 * Math.sign(bays[k][0][0]), -1]);
      for (const [x, facing] of places) seat(x, facing, k);
      for (const person of bays[k]) seat(person[0] + .013 * Math.sign(person[1]), Math.sign(person[1]), k);
    }
    for (const person of bays[k]) rider(person, doors);
    const pole = [133, 375, null, 164, 354, null, 207, 296][k];
    if (pole !== null) {
      trim(pole, ceilingMount, doors ? 7 : 6, 256 - ceilingMount + 4);
      rounded('#6f6556', pole - 4, ceilingMount - 2, 14, 5, 2);
    }
    g.save();
    const railY = doors ? 76 : 80 - k % 3 * 3;
    g.translate(64 + (k % 3) * 13, railY);
    for (const [x, y] of [[-32, -5], [72, 0]]) {
      const top = ceilingMount - railY;
      trim(x - 1.5, top, 3, y - top + 1);
      rounded('#756b5a', x - 5, top - 2, 10, 4, 1.5);
    }
    stroke('#55504bd6', 3, 'M-38 -6 L77 0 M14 -2 V14 M65 0 V16');
    stroke('#e2d3ae90', 1.25, 'M-38 -7 L77 -1');
    for (const [x, y] of [[6, 13], [57, 15]]) {
      roundedPath(x, y, 16, 11, 4);
      g.strokeStyle = '#65564edb';
      g.lineWidth = 2.5;
      g.stroke();
    }
    g.restore();
  }

  for (let k = 0; k < 12; k++) {
    g.save();
    g.translate((k % 4) * 512, Math.floor(k / 4) * 256);
    g.beginPath();
    g.rect(0, 0, 512, 256);
    g.clip();
    if (k < 8) interior(k);
    else wall(k - 8);
    g.restore();
  }
}

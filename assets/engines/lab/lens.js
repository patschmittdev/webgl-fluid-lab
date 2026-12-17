// A distant view of a thin disc around a nonrotating hole.
// Lengths are in hole radii and angles are in radians unless noted.
import { CAPTURE } from "./light.js";

export const LENS_TABLE = Object.freeze({ rows: 256, columns: 256, nearest: 0.001, inside: 0.98, outside: 5, turn: 2 * Math.PI });

// The unscaled flux at the brightest ring, r = 4.7755.
export const FLUX_PEAK = 0.00011458947;

// One fourth-order Runge-Kutta step for u = 1 / r with swept angle as time.
export function advance(u, v, h) {
  const pull = value => -value + 1.5 * value * value;
  const u1 = v;
  const v1 = pull(u);
  const u2 = v + 0.5 * h * v1;
  const v2 = pull(u + 0.5 * h * u1);
  const u3 = v + 0.5 * h * v2;
  const v3 = pull(u + 0.5 * h * u2);
  const u4 = v + h * v3;
  const v4 = pull(u + h * u3);
  return [u + h * (u1 + 2 * u2 + 2 * u3 + u4) / 6, v + h * (v1 + 2 * v2 + 2 * v3 + v4) / 6];
}

export function sweepAngle(impact, step = 0.0005) {
  let u = 0;
  let v = 1 / impact;
  let angle = 0;
  while (angle < 60) {
    const [nextU, nextV] = advance(u, v, step);
    if (nextU >= 1) {
      return { captured: true, angle: angle + step * (1 - u) / (nextU - u) };
    }
    if (nextU <= 0) {
      return { captured: false, angle: angle + step * u / (u - nextU) };
    }
    u = nextU;
    v = nextV;
    angle += step;
  }
  return { captured: false, angle: Infinity };
}

// Pack rows closely on either side of the capture distance.
export function rowImpact(row) {
  const { rows, nearest, inside, outside } = LENS_TABLE;
  const middle = rows / 2;
  const within = row < middle;
  const part = within ? (middle - 1 - row) / (middle - 1) : (row - middle) / (middle - 1);
  const gap = nearest * Math.pow((within ? inside : outside) / nearest, part);
  return CAPTURE * (within ? 1 - gap : 1 + gap);
}

// Each column holds b / r after a given angle. Hold captured rays at r = 1
// and escaped rays at infinity so the table can be filtered linearly.
export function buildLensTable() {
  const { rows, columns, turn } = LENS_TABLE;
  const table = new Float32Array(rows * columns);
  const step = turn / (columns - 1) / 8;
  for (let row = 0; row < rows; row += 1) {
    const impact = rowImpact(row);
    let u = 0;
    let v = 1 / impact;
    let done = false;
    for (let column = 1; column < columns; column += 1) {
      for (let part = 0; part < 8 && !done; part += 1) {
        [u, v] = advance(u, v, step);
        if (u >= 1 || u <= 0) {
          u = u >= 1 ? 1 : 0;
          done = true;
        }
      }
      table[row * columns + column] = impact * u;
    }
  }
  return table;
}

// Match the shader's linear interpolation between texel centres.
export function lensRatio(table, impact, angle) {
  const { rows, columns, nearest, inside, outside, turn } = LENS_TABLE;
  const middle = rows / 2;
  const x = impact / CAPTURE;
  const top = x < 1 ? inside : outside;
  const gap = Math.min(Math.max(Math.abs(x - 1), nearest), top);
  const part = Math.log(gap / nearest) / Math.log(top / nearest);
  const row = x < 1 ? (middle - 1) * (1 - part) : middle + (middle - 1) * part;
  const column = Math.min(Math.max(angle / turn, 0), 1) * (columns - 1);
  const r0 = Math.min(Math.floor(row), rows - 2);
  const c0 = Math.min(Math.floor(column), columns - 2);
  const fr = row - r0;
  const fc = column - c0;
  const at = (r, c) => table[r * columns + c];
  return (at(r0, c0) * (1 - fc) + at(r0, c0 + 1) * fc) * (1 - fr)
    + (at(r0 + 1, c0) * (1 - fc) + at(r0 + 1, c0 + 1) * fc) * fr;
}

// Tilt is in degrees from face on. Scale is one hole radius in screen heights.
export function lensView({ aspect, tilt, x, y, outer }) {
  const angle = tilt * Math.PI / 180;
  const cos = Math.cos(angle);
  const room = Math.min(x, 1 - x) * aspect;
  return { aspect, x, y, sin: Math.sin(angle), cos, scale: Math.min(0.92 * room / (outer + 1), 0.46 / (outer * cos + 4.5)) };
}

// Prefer the first crossing on the disc, then any crossing inside the plane.
export function screenToPlane(table, view, hole, disc, sx, sy) {
  const px = (sx - view.x) * view.aspect / view.scale;
  const py = (sy - view.y) / view.scale;
  const impact = Math.hypot(px, py);
  if (impact < 1e-6) return null;
  const nx = px / impact;
  const ny = py / impact;
  const first = Math.atan2(view.cos, -ny * view.sin);
  const hits = [];
  for (const order of [1, 2]) {
    const angle = first + (order - 1) * Math.PI;
    const ratio = lensRatio(table, impact, angle);
    if (ratio <= 1e-4) continue;
    const r = impact / ratio;
    const s = Math.sin(angle);
    const c = Math.cos(angle);
    const x = hole.x + r * hole.radius * s * nx / view.aspect;
    const y = hole.y + r * hole.radius * (s * ny * view.cos - c * view.sin);
    if (r > 1.1 && x >= 0 && x <= 1 && y >= 0 && y <= 1) {
      hits.push({ x, y, r, order });
    }
  }
  return hits.find(hit => hit.r >= disc.inner && hit.r <= disc.outer) ?? hits[0] ?? null;
}

export function discFlux(r) {
  if (r <= 3) return 0;
  const x = 2 * r;
  const q = Math.sqrt(x);
  const s3 = Math.sqrt(3);
  const s6 = Math.sqrt(6);
  const lg = Math.log((q + s3) * (s6 - s3) / ((q - s3) * (s6 + s3)));
  return Math.max((q - s6 + 0.5 * s3 * lg) / ((x - 3) * x * x * q), 0) / FLUX_PEAK;
}

// Observed over emitted frequency. Positive side is right of the hole.
export function redshift(r, side, sinTilt) {
  return Math.sqrt(1 - 1.5 / r) / (1 + side * sinTilt * Math.sqrt(0.5 / (r * r * r)));
}

const lobe = (x, centre, below, above) => Math.exp(-0.5 * ((x - centre) / (x < centre ? below : above)) ** 2);

// Integrate the visible spectrum to get CIE chromaticity and linear sRGB.
export function blackbody(kelvin) {
  let X = 0;
  let Y = 0;
  let Z = 0;
  for (let nm = 380; nm <= 780; nm += 5) {
    const metres = nm * 1e-9;
    const power = 1 / (metres ** 5 * (Math.exp(0.014387769 / (metres * kelvin)) - 1));
    X += power * (1.056 * lobe(nm, 599.8, 37.9, 31.0) + 0.362 * lobe(nm, 442.0, 16.0, 26.7) - 0.065 * lobe(nm, 501.1, 20.4, 26.2));
    Y += power * (0.821 * lobe(nm, 568.8, 46.9, 40.5) + 0.286 * lobe(nm, 530.9, 16.3, 31.1));
    Z += power * (1.217 * lobe(nm, 437.0, 11.8, 36.0) + 0.681 * lobe(nm, 459.0, 26.0, 13.8));
  }
  const rgb = [
    3.2406 * X - 1.5372 * Y - 0.4986 * Z,
    -0.9689 * X + 1.8758 * Y + 0.0415 * Z,
    0.0557 * X - 0.2040 * Y + 1.0570 * Z,
  ].map(channel => Math.max(channel, 0));
  const most = Math.max(...rgb);
  return { x: X / (X + Y + Z), y: Y / (X + Y + Z), rgb: rgb.map(channel => channel / most) };
}

export function buildGlowRamp(size = 128) {
  const ramp = new Uint8Array(size * 4);
  for (let index = 0; index < size; index += 1) {
    const { rgb } = blackbody(1000 * 40 ** (index / (size - 1)));
    ramp.set([...rgb.map(channel => Math.round(255 * channel)), 255], index * 4);
  }
  return ramp;
}

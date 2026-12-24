// Relativistic helpers for the Black hole preset.
// Lengths are in units of GM/c^2 with M = 1. Spin is the Kerr parameter a/M.

export const KERR_VIEW = Object.freeze({
  outer: 14,
  distance: 38,
  fov: 0.42,
  fluidSpan: 0.46,
  maxSpin: 0.99,
});

export function clampSpin(spin) {
  const value = Number(spin);
  if (!Number.isFinite(value)) return 0;
  return Math.min(KERR_VIEW.maxSpin, Math.max(-KERR_VIEW.maxSpin, value));
}

// Outer event horizon r+ = M + sqrt(M^2 - a^2). Zero spin recovers 2M.
export function horizonRadius(spin) {
  const a = clampSpin(spin);
  return 1 + Math.sqrt(Math.max(0, 1 - a * a));
}

// Bardeen, Press and Teukolsky ISCO. Zero spin recovers 6M.
export function iscoRadius(spin) {
  const a = clampSpin(spin);
  const x = 1 - a * a;
  const z1 = 1 + Math.cbrt(x) * (Math.cbrt(1 + a) + Math.cbrt(1 - a));
  const z2 = Math.sqrt(3 * a * a + z1 * z1);
  const signed = a < 0 ? -1 : 1;
  return 3 + z2 - signed * Math.sqrt(Math.max(0, (3 - z1) * (3 + z1 + 2 * z2)));
}

export function kerrCamera({ aspect, tilt }) {
  const elevation = Math.min(80, Math.max(4, tilt)) * Math.PI / 180;
  const eye = [
    0,
    KERR_VIEW.distance * Math.sin(elevation),
    KERR_VIEW.distance * Math.cos(elevation),
  ];
  const forward = normalize([-eye[0], -eye[1], -eye[2]]);
  const worldUp = Math.abs(forward[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0];
  const right = normalize(cross(forward, worldUp));
  const up = cross(right, forward);
  return { aspect, eye, forward, right, up, elevation };
}

export function cameraRay(view, u, v) {
  const x = (u - 0.5) * view.aspect;
  const y = v - 0.5;
  return normalize([
    view.forward[0] + (x * view.right[0] + y * view.up[0]) * KERR_VIEW.fov * 2,
    view.forward[1] + (x * view.right[1] + y * view.up[1]) * KERR_VIEW.fov * 2,
    view.forward[2] + (x * view.right[2] + y * view.up[2]) * KERR_VIEW.fov * 2,
  ]);
}

// Flat disk-plane hit used only to place paint. The picture itself follows bent rays.
export function screenToDisk(view, hole, spin, u, v) {
  const direction = cameraRay(view, u, v);
  if (Math.abs(direction[1]) < 1e-5) return null;
  const travel = -view.eye[1] / direction[1];
  if (travel <= 0) return null;
  const hit = [
    view.eye[0] + direction[0] * travel,
    0,
    view.eye[2] + direction[2] * travel,
  ];
  const radius = Math.hypot(hit[0], hit[2]);
  if (radius < horizonRadius(spin) * 1.05 || radius > KERR_VIEW.outer * 1.05) {
    return null;
  }
  const mapped = diskToFluid(hit[0], hit[2], view.aspect, hole);
  if (mapped.x < 0 || mapped.x > 1 || mapped.y < 0 || mapped.y > 1) {
    return null;
  }
  return mapped;
}

export function diskToFluid(x, z, aspect, hole) {
  const scale = KERR_VIEW.fluidSpan / KERR_VIEW.outer;
  return {
    x: hole.x + x * scale / aspect,
    y: hole.y + z * scale,
  };
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize(v) {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

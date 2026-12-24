import test from "node:test";
import assert from "node:assert/strict";
import { OPTIONAL_SHADERS } from "../assets/engines/lab.js";
import { CAPTURE, impact, traceRay } from "../assets/engines/lab/light.js";
import {
  LENS_TABLE, advance, sweepAngle, rowImpact, buildLensTable, lensRatio, lensView, screenToPlane,
  redshift, discFlux, blackbody, buildGlowRamp,
} from "../assets/engines/lab/lens.js";

const table = buildLensTable();
const hole = { x: 0.5, y: 0.5, radius: 0.04 };
const disc = { inner: 3, outer: 11 };

function close(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} differs from ${expected} by at least ${tolerance}`);
}

test("weak deflection includes the second order term", () => {
  for (const b of [200, 1000]) {
    const ray = sweepAngle(b);
    assert.equal(ray.captured, false);
    close((ray.angle - Math.PI) * b / 2 - 1, 15 * Math.PI / (32 * b), 2e-4);
  }
});

test("deflection grows logarithmically near capture", () => {
  for (const [gap, tolerance] of [[1e-2, 0.03], [1e-3, 0.004], [1e-4, 0.001]]) {
    close(sweepAngle(CAPTURE * (1 + gap)).angle - Math.PI + Math.log(gap), -0.40023, tolerance);
  }
});

test("capture changes at the critical impact parameter", () => {
  assert.equal(sweepAngle(CAPTURE * 0.999).captured, true);
  assert.equal(sweepAngle(CAPTURE * 1.001).captured, false);
});

test("rays bracket the Gralla, Holz and Wald (2019) boundaries in units of M", () => {
  for (const [larger, smaller, turns, captured] of [
    [6.16, 6.18, 1.5, false],
    [5.22, 5.24, 2.5, false],
    [5.025, 5.005, 1.5, true],
    [5.195, 5.18, 2.5, true],
  ]) {
    const a = sweepAngle(larger / 2);
    const b = sweepAngle(smaller / 2);
    assert.equal(a.captured, captured);
    assert.equal(b.captured, captured);
    assert.ok(a.angle > turns * Math.PI && b.angle < turns * Math.PI);
  }
});

test("the lens agrees with the Light paths tracer", () => {
  const ray = traceRay(-50000, 10, { left: -1e6, right: 50000, bottom: -1e6, top: 1e6 });
  close(-ray.direction, sweepAngle(impact(-50000, 10)).angle - Math.PI, 1e-6);
});

test("table rows begin at infinity and stay outside the horizon", () => {
  assert.equal(table.length, 65536);
  const { rows, columns } = LENS_TABLE;
  for (let row = 0; row < rows; row += 1) {
    const limit = rowImpact(row) + 1e-6;
    close(table[row * columns], 0);
    for (const value of table.subarray(row * columns, (row + 1) * columns)) {
      assert.ok(Number.isFinite(value) && value >= 0 && value <= limit);
    }
  }
});

test("interpolated radii agree with direct integration across the disc", () => {
  let seed = 3;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let count = 0;
  for (let pair = 0; pair < 300; pair += 1) {
    const b = 0.1 + 14.9 * next();
    const psi = 0.05 + 6.15 * next();
    let u = 0;
    let v = 1 / b;
    for (let index = 0; index < 4000; index += 1) {
      [u, v] = advance(u, v, psi / 4000);
      if (u >= 1 || u <= 0) break;
    }
    const r = 1 / u;
    if (r >= 2.8 && r <= 14) {
      close(b / lensRatio(table, b, psi), r, 0.02);
      count += 1;
    }
  }
  assert.ok(count >= 40);
});

test("face on rays meet the expected disc radii", () => {
  for (const [b, r] of [[3.4661, 3], [6.4813, 6], [11.4893, 11]]) {
    close(b / lensRatio(table, b, Math.PI / 2), r, 0.01);
  }
});

test("tilted rays reach the near band and both images of the far side", () => {
  const view = lensView({ aspect: 1.6, tilt: 80, x: 0.42, y: 0.5, outer: 11 });
  close(view.scale, 0.05152);
  const at = d => screenToPlane(table, view, hole, disc, view.x, view.y + d * view.scale);
  for (const [d, y] of [[3.335, 0.62], [-0.522, 0.38]]) {
    const hit = at(d);
    assert.equal(hit.order, 1);
    close(hit.r, 3, 0.02);
    close(hit.y, y, 0.002);
  }
  const edge = at(-3.152);
  assert.equal(edge.order, 2);
  close(edge.r, 3, 0.03);
  assert.ok(edge.y > 0.5);
  const far = at(-4);
  assert.equal(far.order, 2);
  assert.ok(far.r > 5.5 && far.r < 7 && far.y > 0.5);
  const near = at(-1);
  assert.equal(near.order, 1);
  assert.ok(near.r > 5 && near.r < 6.5 && near.y < 0.5);
  for (const d of [0.5, 1.4, -2.3]) assert.equal(at(d), null);
});

test("face on pointers account for screen aspect and miss the shadow", () => {
  const view = lensView({ aspect: 1.6, tilt: 0, x: 0.42, y: 0.5, outer: 11 });
  close(view.scale, 0.46 / 15.5);
  for (const sign of [-1, 1]) {
    const hit = screenToPlane(table, view, hole, disc, view.x + sign * 6.4813 * view.scale / view.aspect, view.y);
    close(hit.x, 0.5 + sign * 0.15, 0.001);
    close(hit.y, 0.5, 0.001);
    close(hit.r, 6, 0.02);
  }
  assert.equal(screenToPlane(table, view, hole, disc, view.x, view.y + view.scale), null);
});

test("approaching gas on the left has the higher observed frequency", () => {
  const sin = Math.sin(80 * Math.PI / 180);
  close(redshift(3, -3.466, sin), 1.3205, 0.002);
  close(redshift(3, 3.466, sin), 0.4828, 0.002);
  for (const r of [3, 6, 11]) close(redshift(r, 0, 1), Math.sqrt(1 - 1.5 / r));
});

test("disc flux vanishes at the inner edge and peaks near 4.7755", () => {
  assert.equal(discFlux(3), 0);
  close(discFlux(4.7755), 1, 0.001);
  close(discFlux(12), 0.2302, 0.001);
  close(discFlux(3.1), 0.0367, 0.001);
});

test("blackbody colours span warm red to blue and the ramp is opaque", () => {
  const white = blackbody(6500);
  close(white.x, 0.3135, 0.003);
  close(white.y, 0.3238, 0.003);
  assert.ok(white.rgb.every(value => value > 0.9));
  const warm = blackbody(1000).rgb;
  close(warm[0], 1);
  assert.ok(warm[1] < 0.05);
  close(warm[2], 0);
  const hot = blackbody(20000).rgb;
  close(hot[2], 1);
  assert.ok(hot[0] < 0.5);
  const ramp = buildGlowRamp(128);
  assert.equal(ramp.length, 512);
  for (let index = 3; index < ramp.length; index += 4) assert.equal(ramp[index], 255);
});

test("the lens layer skips wall samples for rays held at the horizon", () => {
  assert.match(OPTIONAL_SHADERS.lens, /float wallCover\s*=\s*r > 1\.02 \? wallAt\(place\.xy\) : 0\.0;/);
});

test("the lens shader source contains the capture and table constants", () => {
  for (const value of [String(CAPTURE), "256.0", "0.001", "0.98", "5.0"]) {
    assert.ok(OPTIONAL_SHADERS.lens.includes("= " + value + ";"));
  }
});

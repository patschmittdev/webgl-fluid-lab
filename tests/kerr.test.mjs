import test from "node:test";
import assert from "node:assert/strict";
import {
  clampSpin,
  horizonRadius,
  iscoRadius,
  kerrCamera,
  screenToDisk,
  diskToFluid,
} from "../assets/engines/lab/kerr.js";

test("zero spin matches Schwarzschild horizon and ISCO", () => {
  assert.equal(horizonRadius(0), 2);
  assert.equal(iscoRadius(0), 6);
});

test("prograde spin shrinks the horizon and ISCO, retrograde grows the ISCO", () => {
  assert.ok(horizonRadius(0.9) < horizonRadius(0));
  assert.ok(iscoRadius(0.9) < iscoRadius(0));
  assert.ok(iscoRadius(-0.9) > iscoRadius(0));
  assert.equal(clampSpin(4), 0.99);
  assert.equal(clampSpin(-4), -0.99);
  assert.equal(clampSpin("nope"), 0);
});

test("screen centre maps onto the near side of the disc", () => {
  const hole = { x: 0.5, y: 0.5 };
  const view = kerrCamera({ aspect: 4 / 3, tilt: 28 });
  const hit = screenToDisk(view, hole, 0.7, 0.5, 0.42);
  assert.ok(hit);
  assert.ok(hit.x > 0 && hit.x < 1 && hit.y > 0 && hit.y < 1);
  const mapped = diskToFluid(0, 4, 4 / 3, hole);
  assert.ok(Math.abs(mapped.x - 0.5) < 1e-9);
  assert.ok(mapped.y > 0.5);
});

test("rays that miss the disc return no paint location", () => {
  const view = kerrCamera({ aspect: 1, tilt: 28 });
  assert.equal(screenToDisk(view, { x: 0.5, y: 0.5 }, 0, 0.5, 0.98), null);
});

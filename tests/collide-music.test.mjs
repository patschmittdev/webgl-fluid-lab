import test from "node:test";
import assert from "node:assert/strict";
import createEngine from "../assets/engines/lab.js";
import { PRESETS, PHYSICS_DEFAULTS } from "../assets/presets.js";
import { modulateConfig, createMusicResponse } from "../assets/audio.js";

function fixture(t, config) {
  const live = new Set();
  const draws = [];
  const uniforms = [];
  const textures = new Map();
  const buffers = [];
  let framebuffer;
  let program;
  let unit = 0;
  const allocate = kind => {
    const resource = { kind };
    live.add(resource);
    return resource;
  };
  const release = resource => {
    assert.ok(live.delete(resource), "resource deleted once");
  };
  const canvas = {
    style: {},
    width: 640,
    height: 480,
    clientWidth: 640,
    clientHeight: 480,
    addEventListener() {
    },
    removeEventListener() {
    },
    remove() {
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
    },
  };
  const api = {
    TEXTURE0: 100,
    createShader: () => allocate("shader"),
    createProgram: () => allocate("program"),
    createTexture: () => allocate("texture"),
    createFramebuffer: () => allocate("framebuffer"),
    createVertexArray: () => allocate("vao"),
    createBuffer: () => allocate("buffer"),
    deleteBuffer: release,
    bufferData(type, data) {
      buffers.push(data);
    },
    deleteShader: release,
    deleteProgram: release,
    deleteTexture: release,
    deleteFramebuffer: release,
    deleteVertexArray: release,
    getExtension: () => ({}),
    getShaderParameter: () => true,
    shaderSource(shader, source) {
      assert.equal(typeof source, "string");
      shader.source = source;
    },
    attachShader(target, shader) {
      target.source = (target.source ?? "") + shader.source;
    },
    linkProgram(target) {
      target.uniforms = [...target.source.matchAll(/uniform\s+(\w+)\s+(\w+);/g)]
        .map(([, type, name]) => ({ type, name, value: 0 }));
    },
    getProgramParameter: (target, parameter) => parameter === "ACTIVE_UNIFORMS" ? target.uniforms.length : true,
    getActiveUniform: (target, index) => target.uniforms[index],
    getUniformLocation: (target, name) => target.uniforms.find(uniform => uniform.name === name),
    uniform1i(location, value) {
      if (location) {
        location.value = value;
      }
    },
    uniform1f(location, value) {
      if (location) {
        location.value = value;
        uniforms.push({ name: location.name, value });
      }
    },
    uniform2f(location, ...value) {
      if (location) {
        location.value = value;
        uniforms.push({ name: location.name, value });
      }
    },
    uniform3f(location, ...value) {
      if (location) {
        location.value = value;
        uniforms.push({ name: location.name, value });
      }
    },
    useProgram(target) {
      program = target;
    },
    activeTexture(value) {
      unit = value - 100;
    },
    bindTexture(type, texture) {
      textures.set(unit, texture);
    },
    bindFramebuffer(type, target) {
      framebuffer = target;
    },
    framebufferTexture2D(type, attachment, textureType, texture) {
      framebuffer.texture = texture;
    },
    checkFramebufferStatus: () => "FRAMEBUFFER_COMPLETE",
    drawArrays() {
      assert.ok(live.has(program), "program is live");
      if (framebuffer) {
        assert.ok(live.has(framebuffer), "framebuffer is live");
        assert.ok(live.has(framebuffer.texture), "attachment is live");
      }
      for (const uniform of program.uniforms.filter(item => item.type === "sampler2D")) {
        const texture = textures.get(uniform.value);
        assert.ok(live.has(texture), "sampled texture is live: " + uniform.name);
        assert.notEqual(texture, framebuffer?.texture, "no framebuffer feedback: " + uniform.name);
      }
      draws.push(program);
    },
  };
  const noop = () => {
  };
  const gl = new Proxy(api, {
    get(target, key) {
      if (key === "drawingBufferWidth") {
        return canvas.width;
      }
      if (key === "drawingBufferHeight") {
        return canvas.height;
      }
      return target[key] ?? (/^[A-Z0-9_]+$/.test(key) ? key : noop);
    },
  });
  canvas.getContext = () => gl;
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  globalThis.document = { createElement: () => canvas };
  globalThis.window = { devicePixelRatio: 1 };
  t.after(() => {
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
  });
  const host = {
    appendChild() {
    },
  };
  const engine = createEngine(host, { ...PHYSICS_DEFAULTS, ...config });
  t.after(() => {
    engine.destroy();
    assert.equal(live.size, 0, "all GPU resources released");
  });
  return { engine, canvas, draws, live, uniforms, buffers };
}

const ASPECT = 640 / 480;
const COPIES = 2 * PRESETS.collide.config.symmetry;

function heard(overrides = {}) {
  return { bass: 0.3, mid: 0.3, treble: 0.3, overall: 0.4, brightness: 0.3, beat: false, timeSinceBeat: 5, ...overrides };
}

function withRandom(seed, fn) {
  const original = Math.random;
  let state = seed >>> 0;
  Math.random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

// Each injected copy draws velocity then dye, so centres and amounts come in pairs.
function injections(uniforms) {
  const centres = uniforms.filter(item => item.name === "center").map(item => item.value);
  const amounts = uniforms.filter(item => item.name === "amount").map(item => item.value);
  const copies = [];
  for (let i = 0; i + 1 < centres.length; i += 2) {
    copies.push({
      x: (centres[i][0] - 0.5) * ASPECT,
      y: centres[i][1] - 0.5,
      dx: amounts[i][0],
      dy: amounts[i][1],
      color: amounts[i + 1],
    });
  }
  return copies;
}

function hueOf([red, green, blue]) {
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const range = maximum - minimum;
  if (range === 0) return 0;
  let hue;
  if (maximum === red) hue = ((green - blue) / range + 6) % 6;
  else if (maximum === green) hue = (blue - red) / range + 2;
  else hue = (red - green) / range + 4;
  return hue / 6;
}

function hueGap(a, b) {
  const gap = Math.abs(hueOf(a) - hueOf(b)) % 1;
  return Math.min(gap, 1 - gap);
}

function near(a, b, tolerance = 1e-9) {
  return Math.abs(a - b) <= tolerance;
}

function collideEngine(t, config = {}) {
  const { engine, uniforms } = fixture(t, { ...PRESETS.collide.config, ...config });
  engine.musicMapping = PRESETS.collide.music;
  return { engine, uniforms };
}

test("Collide music mapping carries the Phase 1 flags and the mid to vorticity link", () => {
  const music = PRESETS.collide.music;
  assert.equal(music.splitPairs, true);
  assert.equal(music.kickForms, true);
  assert.equal(music.singleBurst, true);
  assert.equal(music.smoothBloom, true);
  assert.equal(music.curl, 0.6);
  for (const [id, preset] of Object.entries(PRESETS)) {
    if (id === "collide") continue;
    for (const key of ["splitPairs", "kickForms", "singleBurst", "smoothBloom", "edges", "energy"]) {
      assert.equal(preset.music[key], undefined, id + " has no " + key);
    }
  }
});

test("Collide soft wisps alternate central ring and edges while music plays", t => {
  const { engine } = collideEngine(t);
  const calls = [];
  engine.burstSplats = (count, soft) => calls.push(["ring", count, soft]);
  engine.edgeSplats = soft => calls.push(["edge", soft]);
  engine.readMusic = () => heard();
  for (let i = 0; i < 60 * 12; i += 1) {
    engine.runFrame(1 / 60, i / 60);
  }
  assert.ok(calls.length >= 4, "wisps keep firing, got " + calls.length);
  assert.ok(calls.every(call => call[0] === "edge" || call[2] === true), "music wisps stay soft");
  const rings = calls.filter(call => call[0] === "ring").length;
  const edges = calls.filter(call => call[0] === "edge").length;
  assert.ok(rings >= 1, "the central ring is fed between kicks");
  assert.ok(edges >= 1, "edges are still fed");
  for (let i = 1; i < calls.length; i += 1) {
    assert.notEqual(calls[i][0], calls[i - 1][0], "ring and edge wisps take turns");
  }
});

test("Collide without music and with zero sensitivity keeps the automatic alternating loop", t => {
  for (const sensitivity of [1, 0]) {
    const { engine } = collideEngine(t, { musicSensitivity: sensitivity });
    const calls = [];
    engine.burstSplats = (count, soft) => calls.push(["ring", soft]);
    engine.edgeSplats = soft => calls.push(["edge", soft]);
    engine.readMusic = sensitivity === 0 ? () => heard({ beat: true, timeSinceBeat: 0 }) : () => null;
    for (let i = 0; i < 60 * 4; i += 1) {
      engine.runFrame(1 / 60, i / 60);
    }
    assert.ok(calls.length >= 4, "automatic loop runs");
    assert.ok(calls.every(call => call[1] === false), "automatic wisps are not soft");
    assert.deepEqual(calls.map(call => call[0]).slice(0, 4), ["edge", "ring", "edge", "ring"]);
  }
});

test("presets without edges keep soft ring bursts while music plays", t => {
  const { engine } = fixture(t, PRESETS.pavel.config);
  engine.musicMapping = { ...PRESETS.pavel.music, energy: PRESETS.collide.music.energy };
  let rings = 0;
  let edges = 0;
  engine.burstSplats = () => { rings += 1; };
  engine.edgeSplats = () => { edges += 1; };
  engine.readMusic = () => heard();
  for (let i = 0; i < 60 * 8; i += 1) {
    engine.runFrame(1 / 60, i / 60);
  }
  assert.ok(rings >= 2);
  assert.equal(edges, 0);
});

test("Collide mirror pairs get contrasting colours while music plays", t => {
  const { engine, uniforms } = collideEngine(t);
  engine.musicEnergy = 0.5;
  engine.musicHue = 0.3;
  uniforms.length = 0;
  engine.burstSplats(1);
  const copies = injections(uniforms);
  assert.equal(copies.length, COPIES);
  const half = COPIES / 2;
  const a = copies[0].color;
  const b = copies[half].color;
  for (let i = 0; i < half; i += 1) {
    assert.ok(copies[i].color.every((v, k) => near(v, a[k], 1e-9)), "mirror 1 shares colour A");
    assert.ok(copies[half + i].color.every((v, k) => near(v, b[k], 1e-9)), "mirror -1 shares colour B");
  }
  assert.ok(hueGap(a, b) > 0.3, "the two mirrors contrast, gap " + hueGap(a, b));
  assert.ok(near(Math.max(...a), Math.max(...b), 1e-9), "both streams keep the same brightness");
});

test("Collide keeps both mirrors visible with black swatches and no usable second hue", t => {
  const { engine, uniforms } = collideEngine(t);
  engine.musicEnergy = 0.5;
  engine.musicHue = 0.3;
  for (const palette of [["#000000", "#00ff00"], ["#000000", "#000000"], ["#00ff00", "#00ff00"]]) {
    engine.config.colorPalette = palette;
    uniforms.length = 0;
    withRandom(7, () => engine.burstSplats(1));
    const copies = injections(uniforms);
    assert.equal(copies.length, COPIES);
    const peak = Math.max(...copies[0].color);
    assert.ok(peak > 0);
    for (const { color } of copies) assert.ok(near(Math.max(...color), peak), palette.join(", "));
  }
  engine.config.colorPalette = ["#000000", "#00ff00", "#0000ff"];
  assert.deepEqual(engine.contrastingColor([0, 0.5, 0]), [0, 0, 0.5]);
  engine.config.colorPalette = ["#000000", "#00ff00"];
  assert.ok(hueGap([0, 1, 0], engine.contrastingColor([0, 1, 0])) > 0.3);
});

test("Collide without music keeps colouring by rotational index", t => {
  const { engine, uniforms } = collideEngine(t);
  assert.equal(engine.musicEnergy, null);
  uniforms.length = 0;
  withRandom(7, () => engine.burstSplats(1));
  const copies = injections(uniforms);
  assert.equal(copies.length, COPIES);
  const half = COPIES / 2;
  // Rotational index colouring: neighbouring copies alternate, and mirrors share their index colour.
  assert.ok(copies[0].color.every((v, k) => near(v, copies[1].color[k])) === false, "neighbours differ");
  for (let i = 0; i < half; i += 1) {
    assert.ok(copies[i].color.every((v, k) => near(v, copies[half + i].color[k])), "mirrored copies share a colour");
  }
});

test("other presets keep colouring symmetric copies by rotational index", t => {
  const { engine, uniforms } = fixture(t, { ...PRESETS.pavel.config, symmetry: 6 });
  engine.musicMapping = PRESETS.pavel.music;
  engine.musicHue = 0.3;
  const colors = [[1, 0, 0], [0, 0, 1]];
  uniforms.length = 0;
  engine.injectNormalized(0.7, 0.6, 100, 40, colors);
  const copies = injections(uniforms);
  assert.equal(copies.length, COPIES);
  for (let i = 0; i < COPIES; i += 1) {
    const expected = colors[(i % (COPIES / 2)) % 2];
    assert.deepEqual(copies[i].color, expected);
  }
});

test("Collide fires one stream set per kick and scales speed with bass", t => {
  const counts = [];
  for (const level of [0.2, 1]) {
    const { engine } = collideEngine(t);
    const seen = [];
    const burst = engine.burstSplats.bind(engine);
    engine.burstSplats = (count, soft) => { if (!soft) seen.push(count); return burst(count, soft); };
    let time = 0;
    engine.readMusic = () => heard({ bass: level, mid: level, overall: level, beat: false });
    for (let i = 0; i < 60 * 6; i += 1, time += 1 / 60) engine.runFrame(1 / 60, time);
    let sinceBeat = 1;
    engine.readMusic = () => {
      const beat = sinceBeat >= 0.5;
      sinceBeat = beat ? 0 : sinceBeat + 1 / 60;
      return heard({ bass: level, mid: level, overall: level, beat, timeSinceBeat: sinceBeat });
    };
    for (let i = 0; i < 60 * 12; i += 1, time += 1 / 60) engine.runFrame(1 / 60, time);
    assert.ok(seen.length >= 10, "kicks fired");
    assert.ok(seen.every(count => count === 1), "one stream set per kick, got " + seen.join(","));
    counts.push(seen.length);
  }

  const speeds = [];
  for (const bass of [0, 0.5, 1]) {
    const { engine, uniforms } = collideEngine(t);
    engine.musicEnergy = 0.6;
    engine.musicDrive = bass;
    uniforms.length = 0;
    withRandom(3, () => engine.burstSplats(1));
    const copies = injections(uniforms);
    assert.equal(copies.length, COPIES);
    speeds.push(Math.hypot(copies[0].dx, copies[0].dy));
  }
  assert.ok(speeds[1] > speeds[0] && speeds[2] > speeds[1], "speed rises with bass");
  // Velocity uniforms are scaled by the solver, so compare ratios instead of absolute values.
  assert.ok(near(speeds[2] / speeds[0], 1.4 / 0.8, 1e-6), "full bass launches at 1.4x the quiet speed");
});

test("other presets with energy would still stack stream sets", t => {
  const { engine } = fixture(t, PRESETS.pavel.config);
  engine.musicMapping = { ...PRESETS.pavel.music, radial: true, energy: PRESETS.collide.music.energy };
  const seen = [];
  engine.burstSplats = (count, soft) => { if (!soft) seen.push(count); };
  engine.readMusic = () => heard({ bass: 1, overall: 1, beat: true, timeSinceBeat: 0 });
  for (let i = 0; i < 60 * 20; i += 1) engine.runFrame(1 / 60, i / 60);
  assert.ok(seen.length > 0);
  assert.ok(seen.some(count => count > PRESETS.pavel.music.bursts), "stacking unchanged outside Collide");
});

function launchGeometry(copies) {
  // Undo the symmetry rotation is unnecessary for the first copy only when phase is 0.
  const first = copies[0];
  const radius = Math.hypot(first.x, first.y);
  const rx = first.x / radius;
  const ry = first.y / radius;
  const speed = Math.hypot(first.dx, first.dy);
  const radial = (first.dx * rx + first.dy * ry) / speed;
  const tangent = (first.dx * ry - first.dy * rx) / speed;
  return { radius, radial, tangent };
}

test("Collide kicks alternate the clap form and the reversed tangent offset form", t => {
  const { engine, uniforms } = collideEngine(t);
  engine.musicEnergy = 0.5;
  engine.musicDrive = 0.4;
  engine.symmetryAngle = 0;
  const forms = [];
  for (let kick = 0; kick < 4; kick += 1) {
    uniforms.length = 0;
    engine.burstSplats(1);
    forms.push(launchGeometry(injections(uniforms)));
  }
  for (const form of forms) {
    assert.ok(form.radial > 0, "streams still launch outward");
  }
  assert.ok(forms[0].tangent > 0.5, "first kick uses today's clap tangent");
  assert.ok(forms[1].tangent < -0.5, "second kick reverses the tangent");
  assert.ok(forms[2].tangent > 0.5);
  assert.ok(forms[3].tangent < -0.5);
  assert.ok(near(forms[0].tangent, -forms[1].tangent, 1e-6), "same tangential weight, opposite sign");
});

test("Collide soft wisps and the no music loop do not use the offset form", t => {
  const { engine, uniforms } = collideEngine(t);
  engine.symmetryAngle = 0;
  for (let i = 0; i < 3; i += 1) {
    uniforms.length = 0;
    engine.burstSplats(1);
    assert.ok(launchGeometry(injections(uniforms)).tangent > 0.5);
    uniforms.length = 0;
    engine.burstSplats(1, true);
    assert.ok(launchGeometry(injections(uniforms)).tangent > 0.5);
  }
  engine.musicEnergy = 0.5;
  engine.musicDrive = 0.4;
  for (let i = 0; i < 4; i += 1) {
    uniforms.length = 0;
    engine.burstSplats(1, true);
    assert.ok(launchGeometry(injections(uniforms)).tangent > 0.5, "soft music wisps keep the clap form");
  }
});

test("sustained bass breathes the Collide launch distance", t => {
  const radii = [];
  for (const bass of [0, 1]) {
    const { engine, uniforms } = collideEngine(t);
    engine.musicEnergy = 0.5;
    engine.musicDrive = bass;
    uniforms.length = 0;
    withRandom(11, () => engine.burstSplats(1));
    radii.push(launchGeometry(injections(uniforms)).radius);
  }
  assert.ok(radii[1] > radii[0] + 0.08, "higher bass launches further out: " + radii.join(", "));
  const quiet = [];
  for (let i = 0; i < 2; i += 1) {
    const { engine, uniforms } = collideEngine(t);
    engine.symmetryAngle = 0;
    uniforms.length = 0;
    withRandom(11, () => engine.burstSplats(1));
    quiet.push(launchGeometry(injections(uniforms)).radius);
    assert.ok(quiet[i] >= 0.2 - 1e-9 && quiet[i] <= 0.26 + 1e-9, "no music keeps the old distance band");
  }
});

test("Collide restores single burst intensity while keeping reduced flashes and splitting dye", t => {
  const brightness = (energy, count, reduceFlashing = false, soft = false) => {
    const { engine, uniforms } = collideEngine(t, { reduceFlashing });
    engine.musicEnergy = energy;
    engine.musicDrive = 0.5;
    uniforms.length = 0;
    engine.burstSplats(count, soft);
    return Math.max(...injections(uniforms)[0].color);
  };
  const spread = Math.min(1, 0.07 / PRESETS.collide.config.splatRadius);
  const unit = PRESETS.collide.config.brightness * 0.15;
  for (const energy of [0, 0.5, 1]) {
    const gain = 3 + 4 * energy;
    assert.ok(near(brightness(energy, 1, true), unit * spread * gain), "reduced flashing keeps the original gain");
    assert.ok(near(brightness(energy, 1, false, true), unit * spread * gain * 0.7), "soft wisps stay soft");
    assert.ok(near(brightness(energy, 1), unit * spread * gain * 1.5), "one stronger burst");
    assert.ok(near(brightness(energy, 2), brightness(energy, 1) / 2), "two stream sets split the dye");
  }
  const { engine, uniforms } = collideEngine(t);
  uniforms.length = 0;
  engine.burstSplats(1);
  assert.ok(near(Math.max(...injections(uniforms)[0].color) / (unit * spread), 9, 1e-6), "no music keeps gain 9");
});

test("Collide bloom follows treble smoothly and stays capped", () => {
  const config = { ...PHYSICS_DEFAULTS, ...PRESETS.collide.config };
  const dt = 1 / 60;
  const features = (treble, i) => heard({ treble, overall: 1, bass: 1, beat: i % 30 === 0, timeSinceBeat: (i % 30) / 60 });
  // A twin without the treble glow gives the energy driven bloom baseline.
  const run = (mapping, trebles) => {
    const lit = createMusicResponse();
    const base = createMusicResponse();
    return trebles.map((treble, i) => {
      const time = (i + 1) * dt;
      const glow = lit(config, mapping, features(treble, i), time).config;
      const plain = base(config, mapping, features(0, i), time).config;
      return { total: glow.bloomIntensity, glow: glow.bloomIntensity - plain.bloomIntensity };
    });
  };
  const trebles = [0, ...Array.from({ length: 240 }, (_, i) => (i % 2)), ...Array(3600).fill(1), ...Array(120).fill(0)];
  const smooth = run(PRESETS.collide.music, trebles);
  const stepped = run({ ...PRESETS.collide.music, smoothBloom: false }, trebles);
  const flicker = values => Math.max(...values.slice(3, 241).map((v, i) => Math.abs(v.glow - values[i + 2].glow)));
  assert.ok(flicker(smooth) < flicker(stepped) / 3, "treble flicker is smoothed: " + flicker(smooth) + " vs " + flicker(stepped));
  assert.ok(smooth[2].glow > 0 && smooth[2].glow < 0.2, "the glow rises gradually, got " + smooth[2].glow);
  assert.ok(Math.max(...smooth.map(v => v.total)) <= 0.95 + 1e-12, "bloom is capped at 0.95");
  assert.ok(Math.max(...stepped.map(v => v.total)) > 1, "without the cap the same passage exceeds 1");
  assert.ok(Math.max(...smooth.map(v => v.glow)) > 0.1, "bloom still responds to treble");
  const releaseStart = smooth[3841].glow;
  const releaseEnd = smooth[3860].glow;
  assert.ok(releaseEnd < releaseStart && releaseEnd > 0, "bloom releases gradually");
});

test("Collide bloom attack and release use about 0.08 s and 0.35 s", () => {
  const config = { ...PHYSICS_DEFAULTS, ...PRESETS.collide.config, bloomIntensity: 0.3 };
  const mapping = { smoothBloom: true };
  const glow = (respond, treble, time) => respond(config, mapping, heard({ treble }), time).config.bloomIntensity - config.bloomIntensity;
  const attack = createMusicResponse();
  glow(attack, 0, 0);
  assert.ok(near(glow(attack, 1, 0.08) / 0.25, 1 - Math.exp(-1), 1e-9), "attack reaches 63 percent after 0.08 s");
  const release = createMusicResponse();
  glow(release, 1, 0);
  let high = 0;
  for (let i = 1; i <= 120; i += 1) high = glow(release, 1, i * 0.05);
  let low = high;
  for (let i = 1; i <= 7; i += 1) low = glow(release, 0, 6 + i * 0.05);
  assert.ok(near(low / high, Math.exp(-1), 1e-6), "release falls to 37 percent after 0.35 s");
});

test("other presets keep the stepped treble bloom", () => {
  const config = { ...PHYSICS_DEFAULTS, ...PRESETS.pavel.config };
  const respond = createMusicResponse();
  const a = respond(config, PRESETS.pavel.music, heard({ treble: 0 }), 0).config.bloomIntensity;
  const b = respond(config, PRESETS.pavel.music, heard({ treble: 1 }), 0.1).config.bloomIntensity;
  assert.equal(b, a, "held until the next third of a second");
  const c = respond(config, PRESETS.pavel.music, heard({ treble: 1 }), 1 / 3).config.bloomIntensity;
  assert.ok(near(c - a, 0.25, 1e-9), "then jumps by the full treble amount");
});

test("Collide mids add vorticity through curl 0.6", () => {
  const config = { ...PHYSICS_DEFAULTS, ...PRESETS.collide.config };
  const quiet = modulateConfig(config, PRESETS.collide.music, heard({ mid: 0 }), 0, 0.5);
  const loud = modulateConfig(config, PRESETS.collide.music, heard({ mid: 1 }), 0, 0.5);
  assert.ok(near(loud.curl - quiet.curl, 0.6, 1e-9));
  const noMusic = modulateConfig(config, PRESETS.collide.music, null, 0, 0.5);
  assert.equal(noMusic.curl, config.curl);
});

test("reduceFlashing leaves Collide bloom at the saved value", () => {
  const config = { ...PHYSICS_DEFAULTS, ...PRESETS.collide.config, reduceFlashing: true };
  const respond = createMusicResponse();
  const burstTimes = [];
  for (let i = 0; i < 300; i += 1) {
    const time = i / 60;
    const result = respond(config, PRESETS.collide.music, heard({ treble: i % 2, overall: 1, beat: true, timeSinceBeat: 0 }), time);
    assert.equal(result.config.bloomIntensity, config.bloomIntensity);
    if (result.burst) burstTimes.push(time);
  }
  for (let i = 1; i < burstTimes.length; i += 1) {
    assert.ok(burstTimes[i] - burstTimes[i - 1] >= 0.5 - 1e-9);
  }
});

test("zero sensitivity leaves every preset untouched, including Collide bloom and curl", () => {
  for (const preset of Object.values(PRESETS)) {
    const config = { ...PHYSICS_DEFAULTS, ...preset.config, musicSensitivity: 0 };
    const respond = createMusicResponse();
    for (let i = 0; i < 30; i += 1) {
      const result = respond(config, preset.music, heard({ bass: 1, mid: 1, treble: 1, overall: 1, beat: true, timeSinceBeat: 0 }), i / 60);
      assert.deepEqual(result.config, config);
      assert.equal(result.burst, false);
    }
  }
});

test("Collide with reduceFlashing keeps one stream set per kick and saved settings", t => {
  const { engine } = collideEngine(t, { reduceFlashing: true });
  const settings = structuredClone(engine.config);
  const seen = [];
  engine.burstSplats = (count, soft) => { if (!soft) seen.push(count); };
  let sinceBeat = 1;
  engine.readMusic = () => {
    const beat = sinceBeat >= 0.6;
    sinceBeat = beat ? 0 : sinceBeat + 1 / 60;
    return heard({ bass: 1, overall: 1, beat, timeSinceBeat: sinceBeat });
  };
  for (let i = 0; i < 60 * 10; i += 1) engine.runFrame(1 / 60, i / 60);
  assert.ok(seen.length > 3);
  assert.ok(seen.every(count => count === 1));
  assert.deepEqual(engine.config, settings);
  assert.equal(engine.musicDisplayConfig.bloomIntensity, settings.bloomIntensity);
});

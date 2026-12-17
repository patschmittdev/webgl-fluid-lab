import test from "node:test";
import assert from "node:assert/strict";
import { buildLensTable, lensView, screenToPlane } from "../assets/engines/lab/lens.js";
import createEngine from "../assets/engines/lab.js";
import { PRESETS, PHYSICS_DEFAULTS, VIEWS } from "../assets/presets.js";
import { FRAGMENT_SHADERS } from "../assets/engines/lab/shaders.js";
import { normalizeConfig } from "../assets/config.js";

function fixture(t, config) {
  const live = new Set();
  const draws = [];
  const effectDraws = [];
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
    TEXTURE4: 104,
    TEXTURE5: 105,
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
      if (["lensField", "threshold", "lensImage"].some(name => declares(program, name))) {
        effectDraws.push({ program, textures: new Map(textures), framebuffer });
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
  return { engine, canvas, draws, live, uniforms, buffers, effectDraws };
}

test("original presets allocate no physics targets and keep their solver pass count", t => {
  const { engine, draws } = fixture(t, PRESETS.pavel.config);
  for (const name of ["pavel", "smoke", "ink"]) {
    engine.setConfig({ ...PHYSICS_DEFAULTS, ...PRESETS[name].config });
    engine.reset({});
    draws.length = 0;
    engine.step(1 / 60);
    assert.equal(draws.length, PRESETS[name].config.pressureIterations + 7);
    assert.equal(engine.targets.obstacles, null);
    assert.equal(engine.targets.temperature, null);
    assert.ok(draws.every(program => !program.source.includes("obstacleField")));
  }
});

test("all new presets and views draw without resource feedback", t => {
  const { engine } = fixture(t, PRESETS.blackhole.config);
  for (const name of ["blackhole", "accretion", "plume", "flame"]) {
    engine.setConfig(PRESETS[name].config);
    engine.reset(PRESETS[name].physics);
    engine.step(1 / 60);
    for (const view of VIEWS) {
      engine.setConfig({ view });
      engine.ensureTargets();
      engine.step(1 / 60);
      engine.render();
      if (view !== "dye") {
        assert.equal(engine.targets.bloom.length, 0);
        assert.equal(engine.targets.sunrays, null);
      }
    }
  }
});

test("walls, heat, resize, resolution changes, and reset release replaced targets", t => {
  const { engine, canvas, live } = fixture(t, PRESETS.pavel.config);
  engine.paintWall(0.4, 0.1, 0.4, 0.9, true);
  engine.setConfig({ heat: 2, buoyancy: 30 });
  engine.injectNormalized(0.2, 0.5, 10, 0, [1, 0, 0]);
  engine.step(1 / 60);
  const oldMask = engine.targets.obstacles.read.texture;
  const oldTemperature = engine.targets.temperature.read.texture;
  canvas.clientWidth = 800;
  engine.resizeCanvas();
  engine.ensureTargets();
  assert.equal(live.has(oldMask), false);
  assert.equal(live.has(oldTemperature), false);
  assert.equal(engine.targets.obstacles, null);
  assert.equal(engine.targets.temperature.height, engine.targets.velocity.height);
  const previousTemperature = engine.targets.temperature.read.texture;
  engine.setConfig({ simResolution: 64 });
  assert.equal(live.has(previousTemperature), false);
  assert.equal(engine.targets.temperature.height, 64);
  engine.clearWalls();
  assert.equal(engine.targets.obstacles, null);
  engine.setConfig({ ...PHYSICS_DEFAULTS, ...PRESETS.pavel.config });
  engine.reset({});
  assert.equal(engine.targets.temperature, null);
  assert.equal(engine.targets.obstacles, null);
});

test("the black hole is not a wall, and temperature view does not retain an unused field", t => {
  const { engine, draws } = fixture(t, PRESETS.blackhole.config);
  engine.reset(PRESETS.blackhole.physics);
  engine.step(1 / 60);
  assert.equal(engine.targets.obstacles, null, "no wall mask until a wall is drawn");
  draws.length = 0;
  engine.step(1 / 60);
  assert.ok(draws.some(program => program.uniforms.some(item => item.name === "holeSpin")), "the swirl is still applied");
  engine.paintWall(0.2, 0.3, 0.2, 0.7, true);
  assert.ok(engine.targets.obstacles);
  engine.clearWalls();
  engine.step(1 / 60);
  assert.equal(engine.targets.obstacles, null);
  engine.setConfig({ ...PHYSICS_DEFAULTS, ...PRESETS.smoke.config, view: "temperature" });
  engine.reset({});
  assert.ok(engine.targets.temperature);
  engine.setConfig({ view: "dye" });
  engine.ensureTargets();
  assert.equal(engine.targets.temperature, null);
});

test("ink uses the display shader and skips glow even when enabled", t => {
  const { engine, canvas, draws } = fixture(t, { ...PRESETS.ink.config, bloom: true, sunrays: true });
  engine.splat(200, 200, 0, 0);
  draws.length = 0;
  engine.render();
  assert.equal(draws.length, 1);
  assert.equal(engine.targets.bloom.length, 0);
  assert.equal(engine.targets.sunrays, null);
  assert.equal(canvas.style.filter, undefined);
  assert.equal(draws[0].uniforms.find(item => item.name === "useInk").value, 1);
  let captured = false;
  canvas.toBlob = () => { captured = true; };
  engine.screenshot();
  assert.equal(captured, true);
});

test("each preset adds a fixed number of solver passes", t => {
  const { engine, draws } = fixture(t, PRESETS.pavel.config);
  const overhead = { pavel: 7, smoke: 7, ink: 7, blackhole: 9, accretion: 8, plume: 11 };
  for (const [name, passes] of Object.entries(overhead)) {
    engine.setConfig({ ...PHYSICS_DEFAULTS, ...PRESETS[name].config });
    engine.reset(PRESETS[name].physics ?? {});
    draws.length = 0;
    engine.step(1 / 60);
    assert.equal(engine.config.flameShading, false);
    assert.equal(draws.length, engine.config.pressureIterations + passes, name);
  }
});

test("splat, inlet, buoyancy, curl and safety limits scale with simulation height", t => {
  const { engine, canvas, uniforms } = fixture(t, PRESETS.pavel.config);
  for (const [width, height] of [[640, 480], [480, 800]]) {
    canvas.clientWidth = width;
    canvas.clientHeight = height;
    engine.resizeCanvas();
    for (const simResolution of [32, 128, 256, 512]) {
      engine.setConfig({ simResolution, inflow: 40, buoyancy: 30, heat: 1, curl: 5 });
      engine.ensureTargets();
      const scale = engine.targets.velocity.height / 128;
      uniforms.length = 0;
      engine.injectNormalized(0.4, 0.5, 100, -50, [1, 1, 1]);
      assert.deepEqual(uniforms.find(item => item.name === "amount").value, [100 * scale, -50 * scale, 0]);
      engine.step(1 / 60);
      assert.ok(uniforms.some(item => item.name === "inflow" && item.value === 40 * scale));
      assert.ok(uniforms.some(item => item.name === "buoyancy" && item.value === 30 * scale));
      assert.ok(uniforms.some(item => item.name === "strength" && item.value === 5 * scale));
      assert.ok(uniforms.filter(item => item.name === "velocityScale").every(item => item.value === scale));
    }
  }
});

test("preset force tuning retains the previous screen-space input speeds", () => {
  const inputs = [
    ["pavel", "splatForce", 6000, 128],
    ["smoke", "splatForce", 6000, 384],
    ["ink", "splatForce", 6000, 384],
    ["plume", "buoyancy", 65, 192],
    ["smoke", "curl", 8, 384],
    ["ink", "curl", 10, 384],
    ["plume", "curl", 6, 192],
  ];
  for (const [name, key, previous, resolution] of inputs) {
    const expected = previous / resolution;
    assert.ok(Math.abs(PRESETS[name].config[key] / 128 - expected) <= expected * 0.05, `${name} ${key}`);
  }
});

test("Flame emitter narrows, heats and accelerates with throttle and emits three fields every step", t => {
  const { engine, draws, uniforms } = fixture(t, PRESETS.flame.config);
  engine.reset(PRESETS.flame.physics);
  const emitter = engine.scene.emitters[0];
  const samples = [];
  for (const throttle of [0.1, 0.2, 0.5, 0.8, 1]) {
    engine.setConfig({ throttle });
    const source = engine.emitterSource(emitter);
    samples.push(source);
    draws.length = 0;
    uniforms.length = 0;
    engine.step(1 / 60);
    assert.equal(draws.length, engine.config.pressureIterations + 12);
    const amounts = uniforms.filter(item => item.name === "amount").map(item => item.value);
    assert.equal(amounts.length, 3);
    assert.ok(amounts[0][0] > 0, "heat is emitted");
    assert.ok(amounts[1].every(value => value > 0), "fuel is emitted");
    assert.equal(amounts[2][1], source.velocity[1] * engine.velocityScale());
    const extent = uniforms.find(item => item.name === "sourceExtent").value;
    const travel = source.velocity[1] / 128 / 60;
    assert.ok(extent[1] >= Math.min(travel, 0.099), "capsule spans the frame travel up to its cap");
    assert.ok(Math.hypot(extent[0] * 640 / 480, extent[1]) <= 0.100001);
  }
  for (let index = 1; index < samples.length; index += 1) {
    assert.ok(samples[index].radius < samples[index - 1].radius);
    assert.ok(samples[index].heat > samples[index - 1].heat);
    assert.ok(samples[index].velocity[1] > samples[index - 1].velocity[1]);
    assert.ok(samples[index].dye[0] < samples[index - 1].dye[0], "higher throttle burns cleaner");
  }
  const ramps = [...FRAGMENT_SHADERS.display.matchAll(/ramp = mix\(ramp, vec3\(([^)]+)\), smoothstep\(([\d.]+), ([\d.]+), heat\)\)/g)]
    .map(([, color, start, end]) => ({ color: color.split(",").map(Number), start: Number(start), end: Number(end) }));
  const [, white, blue, blueWhite] = ramps;
  assert.ok(white.start < blue.start && blue.end < blueWhite.end, "heat bands progress from white through blue to blue-white");
  assert.ok(samples[1].heat < white.start, "low throttle stays below white and blue bands");
  assert.ok(samples[2].heat > white.start && samples[2].heat < blue.start, "middle throttle reaches white but stays below blue");
  assert.ok(samples[4].heat >= blueWhite.end, "full throttle reaches the blue-white band");
  for (const ramp of [blue, blueWhite]) {
    assert.ok(ramp.color[0] < 1 && ramp.color[1] < 1, "hottest colours retain blue without clipping red and green");
  }
  uniforms.length = 0;
  engine.injectNormalized(0.5, 0.5, 10, 10, [1, 0, 0]);
  const amounts = uniforms.filter(item => item.name === "amount").map(item => item.value);
  assert.deepEqual(amounts[1], [1, 1, 1]);
  assert.deepEqual(amounts[2], [engine.config.heat, 0, 0]);
  draws.length = 0;
  engine.render();
  const flamePasses = draws.filter(program => program.uniforms.some(item => item.name === "flameShading" && item.value === 1));
  assert.equal(flamePasses.length, 2, "display and bloom both use heat shading");
});

test("Flame targets survive resolution changes and release on reset and recreation", t => {
  const { engine, live } = fixture(t, PRESETS.flame.config);
  engine.reset(PRESETS.flame.physics);
  engine.step(1 / 60);
  engine.render();
  const temperature = engine.targets.temperature.read.texture;
  const dye = engine.targets.dye.read.texture;
  engine.setConfig({ simResolution: 256, dyeResolution: 1024 });
  assert.equal(live.has(temperature), false);
  assert.equal(live.has(dye), false);
  engine.step(1 / 60);
  engine.render();
  engine.setConfig({ ...PHYSICS_DEFAULTS, ...PRESETS.smoke.config });
  engine.reset({});
  assert.equal(engine.targets.temperature, null);
  engine.render();
  engine.destroy();
  assert.equal(live.size, 0);
  const restored = fixture(t, PRESETS.flame.config);
  restored.engine.reset(PRESETS.flame.physics);
  restored.engine.step(1 / 60);
  restored.engine.render();
  assert.ok(restored.engine.targets.temperature);
});

test("heat shading alone allocates and releases its temperature field", t => {
  const { engine, live } = fixture(t, PRESETS.smoke.config);
  engine.setConfig({ flameShading: true });
  engine.ensureTargets();
  const temperature = engine.targets.temperature.read.texture;
  engine.step(1 / 60);
  engine.render();
  engine.setConfig({ flameShading: false });
  engine.ensureTargets();
  assert.equal(engine.targets.temperature, null);
  assert.equal(live.has(temperature), false);
});

test("music modulation reaches the solver while settings and scene remain unchanged", t => {
  const { engine, uniforms } = fixture(t, PRESETS.pavel.config);
  engine.musicMapping = PRESETS.pavel.music;
  engine.setConfig({ splatRadius: 0.01 });
  const settings = structuredClone(engine.config);
  const original = engine.config;
  const scene = structuredClone(engine.scene);
  engine.readMusic = () => ({ bass: 0, mid: 1, treble: 1, overall: 1, brightness: 0.5, beat: true, timeSinceBeat: 0 });
  uniforms.length = 0;
  engine.runFrame(1 / 60, 1);
  assert.equal(engine.config, original);
  assert.deepEqual(engine.config, settings);
  assert.deepEqual(engine.scene, scene);
  assert.deepEqual(engine.musicDisplayConfig, normalizeConfig(engine.musicDisplayConfig));
  assert.ok(uniforms.some(item => item.name === "strength" && item.value > settings.curl * engine.velocityScale()));
  assert.ok(uniforms.some(item => item.name === "bloomIntensity" && item.value > settings.bloomIntensity));
  assert.ok(uniforms.filter(item => item.name === "radius").every(item => item.value >= 0.01 / 100));
  engine.readMusic = () => null;
  uniforms.length = 0;
  engine.runFrame(1 / 60, 2);
  assert.deepEqual(engine.musicDisplayConfig, settings);
  assert.ok(uniforms.some(item => item.name === "strength" && item.value === settings.curl * engine.velocityScale()));
  assert.equal(engine.musicHue, null);
});

test("music heats the Plume emitter, puffs on a beat, and restores it when stopped", t => {
  const preset = PRESETS.plume;
  const { engine, uniforms } = fixture(t, preset.config);
  engine.setConfig(preset.config);
  engine.reset(preset.physics);
  engine.musicMapping = preset.music;
  const scene = structuredClone(engine.scene);
  const heat = scene.emitters[0].heat;
  engine.readMusic = () => ({ bass: 1, mid: 0, treble: 0, overall: 1, brightness: 0, beat: true, timeSinceBeat: 0 });
  uniforms.length = 0;
  engine.runFrame(1 / 60, 1);
  const amounts = uniforms.filter(item => item.name === "amount").map(item => item.value);
  assert.ok(amounts[0][0] > heat && amounts[0][0] <= 5);
  assert.ok(amounts[1][0] > scene.emitters[0].dye[0], "beat adds a smoke puff");
  assert.deepEqual(engine.scene, scene);
  engine.readMusic = () => null;
  uniforms.length = 0;
  engine.runFrame(1 / 60, 2);
  assert.equal(uniforms.find(item => item.name === "amount").value[0], heat);
});

test("symmetry injects rotated and mirrored copies in the solver, not the display", t => {
  const { engine, uniforms, draws, live } = fixture(t, PRESETS.pavel.config);
  const count = live.size;
  engine.setConfig({ symmetry: 4 });
  uniforms.length = 0;
  draws.length = 0;
  engine.injectNormalized(0.6, 0.55, 10, 0, [1, 0, 0]);
  assert.equal(live.size, count, "no extra targets");
  assert.equal(draws.length, 16, "eight copies, each a velocity and a dye splat");
  const centres = uniforms.filter(item => item.name === "center").map(item => item.value);
  const distinct = new Set(centres.map(([x, y]) => x.toFixed(4) + "," + y.toFixed(4)));
  assert.equal(distinct.size, 8);
  const mean = centres.reduce((sum, [x, y]) => [sum[0] + x / centres.length, sum[1] + y / centres.length], [0, 0]);
  assert.ok(Math.abs(mean[0] - 0.5) < 1e-9 && Math.abs(mean[1] - 0.5) < 1e-9, "copies are centred on the screen");
  const pushes = uniforms.filter(item => item.name === "amount").map(item => item.value).filter((_, index) => index % 2 === 0);
  const net = pushes.reduce((sum, [dx, dy]) => [sum[0] + dx, sum[1] + dy], [0, 0]);
  assert.ok(Math.hypot(...net) < 1e-6, "mirrored pushes cancel");
  engine.setConfig({ symmetry: 0 });
  draws.length = 0;
  engine.injectNormalized(0.6, 0.55, 10, 0, [1, 0, 0]);
  assert.equal(draws.length, 2);
  draws.length = 0;
  engine.step(1 / 60);
  assert.equal(draws.length, engine.config.pressureIterations + 7);
  uniforms.length = 0;
  engine.render();
  assert.ok(uniforms.every(item => item.name !== "mirrors"));
});

test("edge sources are mirrored four ways and aimed at the centre", t => {
  const { engine, uniforms } = fixture(t, PRESETS.collide.config);
  uniforms.length = 0;
  engine.edgeSplats();
  const centres = uniforms.filter(item => item.name === "center").map(item => item.value);
  const pushes = uniforms.filter(item => item.name === "amount").map(item => item.value);
  assert.equal(centres.length, 8, "four copies, each a velocity and a dye splat");
  for (let index = 0; index < centres.length; index += 2) {
    const [x, y] = centres[index];
    assert.ok(Math.min(x, 1 - x, y, 1 - y) < 0.05, "starts at a screen edge");
    assert.ok((0.5 - x) * pushes[index][0] + (0.5 - y) * pushes[index][1] > 0, "pushed toward the centre");
  }
  const mean = centres.reduce((sum, [x, y]) => [sum[0] + x / centres.length, sum[1] + y / centres.length], [0, 0]);
  assert.ok(Math.abs(mean[0] - 0.5) < 1e-9 && Math.abs(mean[1] - 0.5) < 1e-9);
});

test("Collide alternates ring and edge sources without music and respects pause", t => {
  const { engine, uniforms } = fixture(t, PRESETS.collide.config);
  engine.musicMapping = PRESETS.collide.music;
  uniforms.length = 0;
  engine.burstSplats(1);
  const centres = uniforms.filter(item => item.name === "center").map(item => item.value);
  const pushes = uniforms.filter(item => item.name === "amount").map(item => item.value);
  assert.equal(centres.length, 4 * PRESETS.collide.config.symmetry);
  for (let index = 0; index < centres.length; index += 2) {
    const offset = [(centres[index][0] - 0.5) * 640 / 480, centres[index][1] - 0.5];
    assert.ok(offset[0] * pushes[index][0] + offset[1] * pushes[index][1] > 0, "each copy is pushed away from the centre");
  }
  let splats = 0;
  let edges = 0;
  engine.burstSplats = count => { splats += count; };
  engine.edgeSplats = () => { edges += 1; };
  for (let i = 0; i < 80; i += 1) {
    engine.runFrame(1 / 60, i / 60);
  }
  assert.equal(splats + edges, 2);
  assert.equal(edges, 1, "edge and ring sources take turns");
  engine.readMusic = () => ({ bass: 0, mid: 0, treble: 0, overall: 1, brightness: 0, beat: false, timeSinceBeat: Infinity });
  const angle = engine.symmetryAngle;
  engine.runFrame(1 / 60, 2);
  assert.ok(engine.symmetryAngle - angle > 1 / 60 * engine.config.symmetrySpin * 0.4);
  assert.equal(splats + edges, 2);
  engine.togglePause();
  engine.readMusic = () => null;
  for (let i = 0; i < 80; i += 1) {
    engine.runFrame(1 / 60, 3 + i / 60);
  }
  assert.equal(splats + edges, 2);
});

test("a frame that throws stops the loop and reports the error once", t => {
  const { engine } = fixture(t, PRESETS.pavel.config);
  const requested = [];
  const originalRequest = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = callback => requested.push(callback);
  globalThis.cancelAnimationFrame = () => {
  };
  globalThis.window.addEventListener = () => {
  };
  globalThis.window.removeEventListener = () => {
  };
  t.after(() => {
    globalThis.requestAnimationFrame = originalRequest;
    globalThis.cancelAnimationFrame = originalCancel;
  });
  const reported = [];
  engine.onError = error => reported.push(error.message);
  engine.start();
  assert.equal(requested.length, 1);
  engine.frame(16);
  assert.equal(requested.length, 2, "a healthy frame asks for the next one");
  engine.render = () => {
    throw new Error("shader failed");
  };
  engine.frame(32);
  assert.deepEqual(reported, ["shader failed"]);
  assert.equal(engine.running, false);
  assert.equal(requested.length, 2, "no further frame is requested");
  engine.frame(48);
  assert.deepEqual(reported, ["shader failed"]);

  engine.onError = undefined;
  engine.start();
  assert.throws(() => engine.frame(64), /shader failed/);
  assert.equal(engine.running, false);
});

test("drawing or erasing a wall refreshes the wall-reach mask in both directions", t => {
  const { engine, draws, uniforms } = fixture(t, PRESETS.pavel.config);
  for (const value of [true, false]) {
    draws.length = 0;
    uniforms.length = 0;
    engine.paintWall(0.4, 0.1, 0.4, 0.9, value);
    const reach = draws.filter(program => program.uniforms.some(item => item.name === "axis"));
    assert.equal(reach.length, 2);
    assert.deepEqual(uniforms.filter(item => item.name === "axis").map(item => item.value), [[1, 0], [0, 1]]);
    assert.ok(draws.indexOf(reach[0]) > draws.findIndex(program => program.uniforms.some(item => item.name === "startPoint")));
  }
});

test("Ink's random splats and music bursts carry ink, not only motion", t => {
  const { engine, uniforms } = fixture(t, PRESETS.ink.config);
  engine.musicMapping = PRESETS.ink.music;
  for (const inject of [() => engine.multipleSplats(4), () => engine.burstSplats(2)]) {
    uniforms.length = 0;
    inject();
    const dye = uniforms.filter(item => item.name === "amount").filter((_, index) => index % 2 === 1);
    assert.ok(dye.length > 0);
    assert.ok(dye.every(item => item.value.some(channel => channel > 0.05)), "every splat absorbs some light");
  }
});

test("zero music sensitivity leaves Collide as it is without music", t => {
  const { engine } = fixture(t, { ...PRESETS.collide.config, musicSensitivity: 0 });
  engine.musicMapping = PRESETS.collide.music;
  const settings = structuredClone(engine.config);
  let heard = 0;
  engine.readMusic = () => {
    heard += 1;
    return { bass: 1, mid: 1, treble: 1, overall: 1, brightness: 1, beat: true, timeSinceBeat: 0 };
  };
  let automatic = 0;
  engine.nextWisp = () => { automatic += 1; };
  for (let i = 0; i < 80; i += 1) {
    engine.runFrame(1 / 60, i / 60);
  }
  assert.equal(heard, 80, "the level meters still get readings");
  assert.deepEqual(engine.musicDisplayConfig, settings);
  assert.equal(engine.musicEnergy, null);
  assert.equal(engine.musicHue, null);
  assert.ok(automatic >= 1, "the pattern used without music keeps running");
});

test("the black hole spins the fluid near it, feeds its rays to the dye, draws them on screen and scales to a narrow screen", t => {
  const preset = PRESETS.blackhole;
  const { hole, rays } = preset.physics;
  const { engine, canvas, uniforms, draws } = fixture(t, preset.config);
  const last = name => uniforms.findLast(item => item.name === name).value;
  for (const [width, height, fit] of [[640, 480, 1], [400, 800, 0.5]]) {
    canvas.clientWidth = width;
    canvas.clientHeight = height;
    engine.resizeCanvas();
    engine.setConfig(preset.config);
    engine.reset(preset.physics);
    uniforms.length = 0;
    draws.length = 0;
    engine.step(1 / 60);
    assert.deepEqual(last("hole"), [hole.x, hole.y, hole.radius * fit]);
    assert.deepEqual(last("holeSpin"), [hole.spin * engine.velocityScale() * fit, hole.disc * fit]);
    assert.equal(last("holeAspect"), width / height);
    assert.deepEqual(last("rayLow"), rays.colors[0]);
    assert.ok(Math.abs(last("rayTravel")[0] - rays.speed / 60) < 1e-9, "light sets out when the preset starts");
    assert.equal(draws.filter(program => program.uniforms.some(item => item.name === "rayTravel")).length, 1);
    assert.ok(last("rayFeed") > 0 && last("rayFeed") < 1, "the solver pass feeds the dye");
    const onScreen = () => draws.findLast(program => program.uniforms.some(item => item.name === "rayScreen"))
      .uniforms.find(item => item.name === "rayScreen").value;
    assert.equal(onScreen(), 0);
    uniforms.length = 0;
    engine.step(0);
    assert.equal(last("rayFeed"), 0, "a frame with no time in it feeds nothing");
    assert.equal(onScreen(), 0, "and still draws into the dye the same way");
    assert.ok(last("rayWidth") >= rays.width);
    assert.ok(engine.rays.count > 0 && engine.rays.count % 6 === 0);
    for (const [view, gain] of [["dye", 1], ["speed", 0.45]]) {
      engine.setConfig({ view });
      engine.ensureTargets();
      uniforms.length = 0;
      draws.length = 0;
      engine.render();
      assert.ok(draws.at(-1).uniforms.some(item => item.name === "rayTravel"), "the rays are drawn last, over the " + view + " view");
      assert.equal(last("rayFeed"), 0);
      assert.equal(onScreen(), 1);
      assert.equal(last("rayGain"), gain);
      assert.ok(last("rayWidth") >= 4 * 1.25 / height - 1e-12, "at least a pixel wide on screen");
    }
    engine.setConfig({ view: "temperature" });
    engine.ensureTargets();
    draws.length = 0;
    engine.step(1 / 60);
    assert.equal(draws.filter(program => program.uniforms.some(item => item.name === "rayTravel")).length, 2, "the light also warms the fluid");
    engine.setConfig({ view: "dye" });
    assert.equal(preset.config.inflow, 0, "a through-flow would carry the rays off their paths");
  }
  engine.musicMapping = preset.music;
  engine.readMusic = () => ({ bass: 1, mid: 0, treble: 0, overall: 1, brightness: 0, beat: false, timeSinceBeat: 1 });
  uniforms.length = 0;
  engine.runFrame(1 / 60, 1);
  assert.deepEqual(last("holeGlow"), [hole.disc * 0.5, hole.glow * 2], "bass makes the disc flare");
  assert.equal(engine.musicFlare, 1);
  engine.setConfig({ reduceFlashing: true });
  uniforms.length = 0;
  engine.runFrame(1 / 60, 2);
  assert.deepEqual(last("holeGlow"), [hole.disc * 0.5, hole.glow], "Reduce flashing holds the disc steady");
  engine.setConfig({ reduceFlashing: false });
  engine.setConfig({ ...PHYSICS_DEFAULTS, ...PRESETS.plume.config });
  engine.reset(PRESETS.plume.physics);
  assert.equal(engine.rays, null);
  engine.paintWall(0.4, 0.1, 0.4, 0.9, true);
  uniforms.length = 0;
  draws.length = 0;
  engine.step(1 / 60);
  assert.deepEqual(last("hole"), [0, 0, 0], "other presets have no hole, even with walls");
  assert.equal(draws.filter(program => program.uniforms.some(item => item.name === "rayTravel")).length, 0);
  assert.equal(engine.wallShadow, null, "only the black hole keeps a copy of the walls");
});

test("a wall stops the rays that reach it until it is erased or cleared", t => {
  const preset = PRESETS.blackhole;
  const { engine, buffers } = fixture(t, preset.config);
  engine.reset(preset.physics);
  const stopped = () => {
    engine.step(1 / 60);
    const corners = buffers.at(-1);
    let count = 0;
    for (let index = 7; index < corners.length; index += 8) {
      count += corners[index] < 1e9 ? 1 : 0;
    }
    return count;
  };
  assert.equal(stopped(), 0);
  engine.paintWall(0.2, 0.3, 0.2, 0.7, true);
  const blocked = stopped();
  assert.ok(blocked > 0);
  engine.paintWall(0.2, 0.45, 0.2, 0.55, false);
  const gap = stopped();
  assert.ok(gap > 0 && gap < blocked, "a gap lets some rays through");
  engine.paintWall(0.2, 0.3, 0.2, 0.7, false);
  assert.equal(stopped(), 0);
  engine.paintWall(0.2, 0.3, 0.2, 0.7, true);
  engine.clearWalls();
  assert.equal(stopped(), 0);
  const built = buffers.length;
  engine.step(1 / 60);
  assert.equal(buffers.length, built, "the rays are rebuilt only when something changes");
});


function declares(program, name) {
  return program.uniforms.some(item => item.name === name);
}

function closeTo(actual, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should be close to ${expected}`);
}

test("the first lens draw keeps the wall mask bound on unit 7", t => {
  const { engine, effectDraws } = fixture(t, PRESETS.accretion.config);
  engine.reset(PRESETS.accretion.physics);
  engine.paintWall(0.4, 0.1, 0.4, 0.9, true);
  assert.equal(engine.lens, null);
  effectDraws.length = 0;
  engine.render();
  const { program, textures } = effectDraws[0];
  assert.ok(declares(program, "lensField"));
  assert.equal(program.uniforms.find(item => item.name === "obstacleField").value, 7);
  assert.equal(textures.get(7), engine.targets.obstacles.read.texture);
  assert.equal(textures.get(4), engine.lens.table.texture);
  assert.equal(textures.get(5), engine.lens.glow.texture);
});

test("the lens follows viewing controls and music only in the normal dye view", t => {
  const preset = PRESETS.accretion;
  const { engine, draws, uniforms } = fixture(t, preset.config);
  const last = name => uniforms.findLast(item => item.name === name).value;
  const checkTilt = degrees => {
    const angle = degrees * Math.PI / 180;
    closeTo(last("lensTilt")[0], Math.sin(angle), 1e-12);
    closeTo(last("lensTilt")[1], Math.cos(angle), 1e-12);
  };
  engine.reset(preset.physics);
  engine.render();
  assert.ok(declares(draws.at(-1), "lensView"));
  assert.ok(declares(draws.at(-1), "lensImage"));
  assert.ok(!draws.some(program => declares(program, "rayTravel")));
  checkTilt(80);
  [0.6, 3600, 1.8].forEach((value, index) => closeTo(last("lensLight")[index], value));
  engine.setConfig({ tilt: 30, beaming: 1 });
  engine.render();
  checkTilt(30);
  closeTo(last("lensLight")[0], 1);

  for (const [view, inverted, field] of [["speed", false, "view"], ["dye", true, "useInk"]]) {
    engine.setConfig({ view, inverted });
    engine.render();
    assert.ok(declares(draws.at(-1), field));
    assert.ok(!declares(draws.at(-1), "lensView"));
    assert.equal(engine.targets.lens, null);
  }

  engine.setConfig({ inverted: false, musicSensitivity: 1 });
  engine.musicMapping = preset.music;
  engine.readMusic = () => ({ bass: 1, mid: 0, treble: 0, overall: 1, brightness: 0, beat: false, timeSinceBeat: 1 });
  engine.runFrame(1 / 60, 1);
  closeTo(last("lensLight")[2], 2.7);
  assert.ok(last("lensSky")[1] > 0);
  engine.setConfig({ reduceFlashing: true });
  engine.runFrame(1 / 60, 2);
  closeTo(last("lensLight")[2], 1.8);
  assert.equal(last("lensSky")[1], 0);

  const tables = engine.lens;
  engine.setConfig(PRESETS.blackhole.config);
  engine.reset(PRESETS.blackhole.physics);
  assert.equal(engine.lens, tables);
  assert.equal(engine.targets.lens, null);
  engine.step(1 / 60);
  engine.render();
  assert.equal(engine.targets.lens, null);
  assert.ok(declares(draws.at(-1), "rayTravel"));
});

test("gas clumps add three splats at each interval after reset", t => {
  const { engine, draws } = fixture(t, PRESETS.accretion.config);
  engine.reset(PRESETS.accretion.physics);
  const arrivals = [];
  for (let step = 1; step <= 60; step += 1) {
    draws.length = 0;
    engine.step(1 / 60);
    if (step === 1) assert.equal(draws.length, engine.config.pressureIterations + 8);
    const splats = draws.filter(program => declares(program, "center"));
    if (splats.length) arrivals.push([step, splats.length]);
  }
  assert.deepEqual(arrivals, [[14, 3], [27, 3], [40, 3], [53, 3]]);
});

function portraitLens(t) {
  const lab = fixture(t, PRESETS.accretion.config);
  lab.canvas.clientWidth = 390;
  lab.canvas.clientHeight = 844;
  lab.engine.resizeCanvas();
  lab.engine.reset(PRESETS.accretion.physics);
  return lab;
}

test("portrait clump distances and splat areas scale with the fitted hole", t => {
  const { engine, uniforms } = portraitLens(t);
  const { hole } = engine.scene;
  const { clump } = hole.lens;
  const aspect = 390 / 844;
  uniforms.length = 0;
  engine.feedClumps(clump.interval);
  const centers = uniforms.filter(item => item.name === "center");
  assert.equal(centers.length, 3);
  for (const { value: [x, y] } of centers) {
    const r = Math.hypot((x - hole.x) * aspect, y - hole.y) / (hole.radius * aspect);
    assert.ok(r >= clump.reach[0] && r <= clump.reach[1]);
  }
  closeTo(uniforms.find(item => item.name === "radius").value, clump.radius * aspect ** 2);
});

test("a small portrait paint move splats velocity and dye at the fitted lens hit", t => {
  const { engine, draws, uniforms } = portraitLens(t);
  const pointer = engine.mousePointer;
  const aspect = 390 / 844;
  const view = lensView({ aspect, tilt: 80, x: 0.42, y: 0.5, outer: 11 });
  const hit = screenToPlane(buildLensTable(), view, { x: 0.5, y: 0.5, radius: 0.04 * aspect },
    { inner: 3, outer: 11 }, 212 / 390, 1 - 424 / 844);
  engine.beginPointer(pointer, 210, 424);
  engine.movePointer(pointer, 212, 424, false);
  assert.equal(pointer.moved, true);
  draws.length = uniforms.length = 0;
  engine.applyPointerInputs();
  assert.equal(draws.filter(program => declares(program, "center")).length, 2);
  const centers = uniforms.filter(item => item.name === "center");
  assert.equal(centers.length, 2);
  for (const { value: [x, y] } of centers) {
    closeTo(x, hit.x);
    closeTo(y, hit.y);
  }
});

test("a one pixel portrait image seam restarts the wall stroke in both directions", t => {
  const { engine } = portraitLens(t);
  engine.tool = "wall";
  const pointer = engine.mousePointer;
  assert.equal(engine.pointerPosition(129, 422).order, 2);
  assert.equal(engine.pointerPosition(130, 422).order, 1);
  engine.beginPointer(pointer, 129, 422);
  for (const x of [130, 129]) {
    const hit = engine.pointerPosition(x, 422);
    engine.movePointer(pointer, x, 422, false);
    assert.equal(pointer.moved, false);
    closeTo(pointer.strokeX, hit.x);
    closeTo(pointer.strokeY, hit.y);
    closeTo(pointer.dx, 0);
    closeTo(pointer.dy, 0);
  }
});

test("steep near band strokes survive 20 px at tilt 80 and 10 px at tilt 87", t => {
  const { engine, canvas } = portraitLens(t);
  const pointer = engine.mousePointer;
  engine.beginPointer(pointer, 210, 424);
  engine.movePointer(pointer, 210, 444, false);
  assert.equal(pointer.moved, true);
  assert.ok(pointer.dy < -0.16);

  canvas.clientWidth = 1280;
  canvas.clientHeight = 800;
  engine.resizeCanvas();
  engine.setConfig({ tilt: 87 });
  engine.beginPointer(pointer, 394, 400);
  engine.movePointer(pointer, 394, 410, false);
  assert.equal(pointer.moved, true);
});

test("same image jumps use aspect corrected distance and a fitted cutoff", t => {
  const { engine } = portraitLens(t);
  const pointer = engine.mousePointer;
  // The first move spans 6.35 radii with aspect correction, the second spans 17.1.
  engine.beginPointer(pointer, 215, 422);
  engine.movePointer(pointer, 295, 422, false);
  assert.equal(pointer.moved, true);
  engine.movePointer(pointer, 60, 422, false);
  assert.equal(pointer.moved, false);
  closeTo(pointer.strokeX, pointer.x);
});

test("the lens maps pointers to gas and restarts strokes across gaps and image jumps", t => {
  const { engine, draws } = fixture(t, PRESETS.accretion.config);
  engine.reset(PRESETS.accretion.physics);
  const pointer = engine.mousePointer;
  const view = lensView({ aspect: 640 / 480, tilt: 80, x: 0.42, y: 0.5, outer: 11 });
  const hit = screenToPlane(buildLensTable(), view, { x: 0.5, y: 0.5, radius: 0.04 }, { inner: 3, outer: 11 }, 0.2, 0.52);
  engine.beginPointer(pointer, 128, 230.4);
  closeTo(pointer.x, hit.x);
  closeTo(pointer.y, hit.y);
  closeTo(pointer.x, 0.3225, 0.001);
  closeTo(pointer.y, 0.5929, 0.001);
  engine.setConfig({ view: "speed" });
  engine.beginPointer(pointer, 128, 230.4);
  closeTo(pointer.x, 0.2);
  closeTo(pointer.y, 0.52);

  engine.setConfig({ view: "dye" });
  engine.beginPointer(pointer, 268.8, 211.2);
  assert.equal(pointer.initialized, false);
  draws.length = 0;
  engine.applyPointerInputs();
  assert.equal(draws.length, 0);
  engine.movePointer(pointer, 128, 230.4, false);
  closeTo(pointer.strokeX, hit.x);
  closeTo(pointer.strokeY, hit.y);
  engine.movePointer(pointer, 409.6, 230.4, false);
  closeTo(pointer.strokeX, 1 - hit.x);
  assert.equal(pointer.moved, false);
  closeTo(pointer.dx, 0);
  closeTo(pointer.dy, 0);
  engine.movePointer(pointer, 268.8, 211.2, false);
  assert.equal(pointer.initialized, false);
  assert.equal(pointer.moved, false);
});

test("bloom reads the lensed image before the final display", t => {
  const { engine, draws, effectDraws } = fixture(t, PRESETS.accretion.config);
  engine.reset(PRESETS.accretion.physics);
  assert.equal(engine.targets.lens, null);
  engine.setConfig({ flameShading: true, sunrays: true });
  draws.length = 0;
  effectDraws.length = 0;
  engine.render();
  const target = engine.targets.lens;
  assert.equal(Math.min(target.width, target.height), 480);
  assert.equal(engine.targets.sunrays, null);
  const [lens, prefilter, show] = effectDraws;
  assert.equal(lens.framebuffer, target.framebuffer);
  assert.equal(lens.textures.get(0), engine.targets.dye.read.texture);
  assert.equal(prefilter.textures.get(0), target.texture);
  assert.equal(prefilter.program.uniforms.find(item => item.name === "flameShading").value, 0);
  assert.equal(show.framebuffer, null);
  assert.equal(show.textures.get(0), target.texture);
  assert.equal(show.textures.get(1), engine.targets.bloom[0].read.texture);
  closeTo(show.program.uniforms.find(item => item.name === "holeAspect").value, 640 / 480);
  assert.equal(show.program.uniforms.find(item => item.name === "useBloom").value, 1);
  const steps = Math.min(engine.config.bloomIterations, engine.targets.bloom.length - 1);
  assert.ok(steps > 0);
  const expected = ["lens", "bloomPrefilter", ...Array(steps).fill("bloomDownsample"), ...Array(steps).fill("bloomUpsample"), "lensShow"];
  assert.equal(draws.length, expected.length);
  expected.forEach((name, index) => assert.equal(draws[index], engine.programs.get(name).handle));

  engine.setConfig({ bloom: false, transparent: true });
  draws.length = 0;
  effectDraws.length = 0;
  engine.render();
  assert.equal(draws.length, 2);
  assert.equal(draws[0], lens.program);
  assert.equal(draws[1], show.program);
  assert.equal(effectDraws[1].textures.get(1), target.texture);
  assert.equal(show.program.uniforms.find(item => item.name === "useBloom").value, 0);
  assert.equal(show.program.uniforms.find(item => item.name === "useTransparency").value, 1);
});

test("high density lens targets track dye resolution and are freed on view changes", t => {
  const { engine, canvas, live, uniforms } = fixture(t, PRESETS.accretion.config);
  window.devicePixelRatio = 2;
  canvas.clientWidth = 1280;
  canvas.clientHeight = 800;
  engine.resizeCanvas();
  engine.reset(PRESETS.accretion.physics);
  let previous = null;
  for (const [dyeResolution, height] of [[2048, 1229], [1024, 614], [512, 480]]) {
    engine.setConfig({ dyeResolution });
    engine.render();
    const target = engine.targets.lens;
    assert.equal(target.height, height);
    closeTo(uniforms.findLast(item => item.name === "lensPixel").value, 1 / (height * engine.lensView().scale));
    if (previous) {
      assert.ok(!live.has(previous.texture));
      assert.ok(!live.has(previous.framebuffer));
    }
    previous = target;
  }
  for (const view of VIEWS.slice(1)) {
    const target = engine.targets.lens;
    engine.setConfig({ view });
    engine.render();
    assert.equal(engine.targets.lens, null);
    assert.ok(!live.has(target.texture));
    assert.ok(!live.has(target.framebuffer));
    engine.setConfig({ view: "dye" });
    engine.render();
  }
});

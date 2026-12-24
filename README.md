# WebGL Fluid Lab

A fluid simulation that runs in the browser. Paint dye, draw walls for the flow to go around, heat the fluid so it rises, or let music push it around. It is a static page: WebGL2, no build step, no dependencies.

**Live demo:** [patschmittdev.github.io/webgl-fluid-lab](https://patschmittdev.github.io/webgl-fluid-lab/)

![Pavel 2017 preset: rainbow dye painted and splashed across a dark canvas, curling as it flows](media/pavel-2017.gif)

| Flame | Ink |
| --- | --- |
| ![Flame preset: a flame burns from a nozzle at the bottom while a painted stroke of fire drifts above it](media/flame.gif) | ![Ink preset: red and blue ink strokes spread and curl on a light page](media/ink.gif) |

It started from the look of Pavel Dobryakov's 2017 WebGL fluid demo, which is still the default preset. The solver, shaders, presets and UI here are written for this repo.

## Run locally

```bash
npx --yes serve . -p 4173
```

Open `http://localhost:4173`. Opening `index.html` from disk will not work, because browsers do not load ES modules from `file://` URLs.

The page needs WebGL2 and the `EXT_color_buffer_float` extension. If startup fails, the panel shows the error. [Firefox startup problems have been reported (#7)](https://github.com/patschmittdev/webgl-fluid-lab/issues/7). If you run into one, try Chrome or Edge.

## Presets

- **Pavel 2017**: the default. Rainbow dye with glow and light rays.
- **Smoke**: soft grey plumes.
- **Flame**: a flame from a nozzle at the bottom, coloured by its own heat, white at the base through yellow and orange, with grey smoke where it has cooled.
- **Ink**: ink on a light page. Thin strokes make a wash and overlapping inks darken.
- **Black hole**: a black hole and the disc of gas around it, as a distant observer would see them from just above the disc. The gas is the fluid. It is simulated flat, in the plane of the disc, and each pixel follows the path light takes around a black hole that does not spin, back to the place in that plane it came from. That is why the far side of the disc stands up over the top of the hole, why a second image of the disc hangs below it, and why a thin ring hugs the shadow. Gas moving toward you is brighter and whiter than gas moving away. Paint to add gas where you point, and draw walls for it to flow around. Viewing angle and Doppler beaming are under Physics. The paths, the shape of the image, the shifts and the way brightness falls with distance are physical. The temperature is chosen for colour. A real disc is far hotter and would look blue-white. The stars are bent by a simpler rule than the disc, and the ring nearest the shadow is drawn separately. The other views show the disc from above.
- **Light paths**: a flat slice through a black hole, seen from above. Rays of light enter from the left, and each one follows the path light takes around a black hole that does not spin. The outer rays bend and cross behind it, and the closer ones fall in. The two that pass just outside the capture distance are turned right round the hole and leave steeply. Near the hole the fluid swirls and carries light off the rays that reach it, which builds the glowing disc. The other views show the same scene: the swirl in Speed, the low pressure at its centre, and the disc warming in Temperature. Draw a wall and it casts a shadow, and bent rays reach part of the way into it. Only the paths are physical. The brightness, the colours and the disc are not.
- **Plume**: warm smoke rising from the bottom on buoyancy alone.
- **Collide**: every splat is repeated around the centre, rotated and mirrored, inside the simulation. Mirrored pairs of streams run into each other and shoot outward. It is built for music.

## Controls

Hover over any control, or focus it with the keyboard, for a one-line description.

- **Paint, Wall, Erase**: drag on the canvas to add dye and push the fluid, draw solid walls, or rub walls out. Clear walls removes all of them. The black hole is not a wall and cannot be erased.
- **View**: dye, speed, vorticity, pressure or temperature. Glow applies to the dye view only.
- **Pause, Splats, Screenshot, Reset**: Reset clears the fluid and restores the current preset's settings. Screenshot saves the current view as a PNG.
- **Colour, Glow, Paint, Physics, Simulation**: sliders and toggles, collapsed by default. Symmetry in Paint gives any preset Collide's repeated splats.
- **Share**: export or import the preset and settings as JSON, or copy a link that opens the lab with the same preset and settings. Drawn walls are not included.

Settings from a link or a JSON file are checked before use: unknown keys are dropped, numbers are clamped to the slider ranges, and colours must be `#rrggbb`. Only the splat count is kept between visits (in `localStorage`); a visit without a shared link starts on Pavel 2017.

## Keys

- `Space`: random splats
- `P`: pause (you can still paint)
- `M`: start or stop the demo beat
- `J`: continuous jet
- `H`: hide or show the panel
- `D`, `W`, `E`: Paint, Wall, Erase
- `V`: next view

Keys pressed with Ctrl, Alt, Shift or Cmd are left to the browser.

## Music

Open Music and pick a source:

- **Use tab audio**: share a browser tab that is playing music and tick Share audio. This needs Chrome or Edge.
- **Demo beat**: a generated drum loop, for trying it out.
- **Choose a track**: an audio file from your computer. You can also drop one on the page.

The page measures bass, mid and treble, finds beats, and follows how loud and busy the track is. Each preset responds in its own way: Collide fires its central ring on beats and drifts softer wisps in from the edges between them, Flame burns harder with the bass, the black hole's disc flares with it. Stopping the music puts everything back.

No audio is bundled, uploaded or recorded, and the microphone is never used. **Reduce flashing** limits beat bursts to two a second and stops music from changing the glow or flaring the black hole's disc. It starts switched on when the device asks for reduced motion.

## Performance

Presets start at the highest resolution the sliders allow (simulation 512, dye 2048). If the first two seconds average under 30 frames a second, both are halved, and halved again if needed, down to 128 and 512. The status line says when this happens. Phones start with lower caps.

## How it works

Each frame the solver moves velocity and dye along the flow, strengthens small swirls, solves for pressure, and removes the part of the velocity that would compress the fluid. Optional passes add heat and buoyancy, solid walls, a left-to-right inlet and outlet, and a held swirl around the black hole. When Black hole first starts, the engine traces one ray per impact parameter and stores its distance along the path in a table. Each pixel reads the table twice to find the first two crossings of the disc plane.

In Light paths the rays are separate from the fluid. Their paths are worked out when the preset starts, or when a wall changes, and drawn over the picture each frame. Near the hole their light is also fed into the dye, which the swirl carries round.

```text
index.html
assets/
  app.js                  UI, state, share links
  help.js                 tooltip text
  config.js               settings validation and share-link encoding
  presets.js              presets, defaults and slider ranges
  audio.js                spectrum levels, beat detection and music mapping
  music.js                audio sources
  resolution-monitor.js   frame-rate check and resolution fallback
  styles.css
  engines/
    lab.js                solver and GPU resources
    lab/shaders.js        core simulation and display shaders
    lab/physics-shaders.js  walls, through-flow, heat, black hole, field views
    lab/lens.js             what a distant observer sees of the disc
    lab/light.js            paths of light around the black hole
tests/
```

## Tests

```bash
npm test
```

This needs Node.js and nothing else. The tests cover settings validation, the audio maths, and the order and inputs of the solver's passes against a stand-in for WebGL. They also check the lens table against known limits. They do not compile shaders or check what is drawn; that has to be done in a browser.

## Credits

Inspired by [Pavel Dobryakov's WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) (MIT, 2017). The method is the well-known one described in [GPU Gems, chapter 38](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu), and nothing here claims to have invented it. See `NOTICE` for the original copyright notice.

Other projects looked at along the way:

- [WebGL Fluid Enhanced](https://github.com/michaelbrusegard/WebGL-Fluid-Enhanced)
- [mharrys/fluids-2d](https://github.com/mharrys/fluids-2d)
- [haxiomic/GPU-Fluid-Experiments](https://github.com/haxiomic/GPU-Fluid-Experiments)

## Licence

MIT. See `LICENSE`.

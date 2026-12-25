# PlayGround

<!-- omgithub:readme:start -->
## 🚀 Build, play, and remix with OMGithub

**Created using [OMGithub.com](https://go.ondev.store/).**

[![OMGithub](https://img.shields.io/badge/OMGithub-Open%20project-orange?style=for-the-badge)](https://go.ondev.store/almehmadihamza-arch/PlayGround)
[![GitHub](https://img.shields.io/badge/GitHub-Source-181717?logo=github&style=for-the-badge)](https://github.com/almehmadihamza-arch/PlayGround)

- 🎮 [Open the project](https://go.ondev.store/almehmadihamza-arch/PlayGround).
- ✨ [Remix this project](https://go.ondev.store/almehmadihamza-arch/PlayGround?remix=1).
- 💻 [Explore the source](https://github.com/almehmadihamza-arch/PlayGround).
- 🛠️ [Check build runs](https://github.com/almehmadihamza-arch/PlayGround/actions).
- 🐛 [Report an issue](https://github.com/almehmadihamza-arch/PlayGround/issues).
- 👤 [Explore the creator's projects](https://go.ondev.store/almehmadihamza-arch).
- 🌍 [Create with OMGithub](https://go.ondev.store/).
<!-- omgithub:readme:end -->

---

# CRASH LAB — Soft-Body Proving Ground

A playable, mobile-oriented 3D soft-body crash simulator built with locally vendored Three.js. No build step and no external runtime assets: every vehicle, environment surface, texture, particle and sound is generated procedurally in the browser.

## Play

Serve the repository root over HTTP and open `index.html` (for example `python3 -m http.server 3002`, then visit `http://localhost:3002`).

## Controls

| Action | Keyboard | Touch / mouse |
| --- | --- | --- |
| Accelerate | `W` / `↑` | **GAS** pedal |
| Brake / reverse | `S` / `↓` | **REV / BRAKE** pedal |
| Steer | `A` `D` / `←` `→` | **LEFT** / **RIGHT** pedals |
| Handbrake | `Space` | — |
| Repair vehicle | `F` | **Repair** button |
| Reset to grid | `R` | **Reset** button |
| Slow motion (0.3×) | `T` | **Slow-Mo** button |
| Cycle camera (Chase, Cockpit, Bumper, Drone) | `C` | **Camera** button |
| Switch sedan | `V` | **Vehicle** button |
| Orbit / zoom camera | drag / scroll wheel | drag / pinch |
| Mute audio | `M` | — |

Touch pedals support multi-touch (hold gas and steer at the same time).

## Features

- Four factory-stock 1990s/2000s sedans — '94 Meridian 240S, '06 Veloce GT, '98 Halcyon LX and '02 Corsair SE — each with its own body proportions, paint, trim and performance figures.
- Procedural model detail: chrome grilles, rectangular/angular headlights, amber indicators, steel wheels with silver hubcaps, trim, mirrors, wipers, plate, interior, glass, roof frame and lamps.
- Soft-body damage: crashable panels crumple per-vertex and stay bent, glass panes shatter into pooled fragments, lights break, wheels/hubcaps take damage, and bumpers, hood, trunk lid, doors, fenders, quarter panels and hubcaps can shear off as physics-driven debris.
- Arcade-simulation driving: rear-wheel-drive bicycle model with speed-sensitive steering, lateral grip and oversteer hint, handbrake slides, suspension squat/pitch/roll, terrain following, launches and landings, engine damage affecting power, and impact shake.
- Open proving ground with a crash wall, impact poles, side barriers, jump ramps, a 16 m cliff drop, suspension bumps, and surface-aware skid marks, dust, smoke, sparks and glass.
- Procedural WebAudio engine, tyre, impact, glass and hubcap sounds; mute with `M`.
- Responsive HUD and touch controls for desktop and mobile portrait/landscape, with safe-area support and a live speedometer, gear, structural integrity and FPS readout.

## Project layout

- `src/main.js` — renderer, input, cameras, HUD, slow motion and game loop.
- `src/vehicle.js` — vehicle session physics, collision response, damage, debris and repair.
- `src/carModel.js` — procedural sedan construction and damageable parts.
- `src/carSpecs.js` — sedan catalogue, dimensions and performance specs.
- `src/world.js` — proving-ground geometry, colliders, textures and sky/lighting.
- `src/effects.js` / `src/audio.js` — pooled particles, skid marks and procedural audio.
- `vendor/` — vendored Three.js module and addons.

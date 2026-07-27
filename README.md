<div align="center">

# 🏝️ Castoff

**A top-down open-world survival game that runs entirely in your browser.**

Wash ashore with nothing. Chop, mine, forage, craft, build, fight, and sail
between islands before thirst, hunger, or the wolves get to you first.

[![Play Now](https://img.shields.io/badge/▶_Play_Now-e0a852?style=for-the-badge&logoColor=white)](https://arafatomer66.github.io/castoff/)

![Angular](https://img.shields.io/badge/Angular-22-dd0031?style=flat-square&logo=angular&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Canvas](https://img.shields.io/badge/HTML5_Canvas-2D-e34f26?style=flat-square&logo=html5&logoColor=white)
![Zero deps](https://img.shields.io/badge/game_engine-zero_deps-4c7a3d?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)

</div>

---

## What is this?

Castoff is a complete survival sandbox built **from scratch** — no game engine,
no physics library, no sprite packs. The world is generated procedurally and
drawn with raw Canvas 2D calls, wrapped in an Angular shell that handles the UI.

It's a real loop: manage three vitals, gather across a biome-varied archipelago,
climb a tool tier, fortify a base, survive the night, and sail to new islands.

## Features

### 🌍 Procedural open world

A 100×100 tile archipelago generated at runtime with wobbly, organic coastlines
and blended shorelines — three islands, each with its own resource character:

| Island | Location | Character |
| :-- | :-- | :-- |
| **Home** | Center | Balanced — a fair start |
| **Rocky Isle** | Northeast | Stone-rich, sparse trees |
| **Forest Isle** | Southwest | Dense forest and berries — and wolves |

### 🎒 Survival loop

Health, thirst, and hunger drain in real time. Let thirst or hunger bottom out
and health starts draining too. Eat berries, drink at the shore, or rest beside
a campfire to recover.

### ⚒️ Crafting & tool tiers

Tools aren't cosmetic — the best one you own **auto-equips** as your weapon, and
a matching tool doubles your gather yield.

| Item | Cost | Effect |
| :-- | :-- | :-- |
| 🪓 **Axe** | 3 wood | 2× wood per chop · 14 dmg |
| ⛏️ **Pickaxe** | 2 wood, 2 stone | 2× stone per mine · 12 dmg |
| 🗡️ **Spear** | 4 wood, 2 stone | Longest reach · 18 dmg |
| 🛶 **Raft** | 8 wood, 3 stone | Sail between islands |
| 🔥 **Campfire** | 6 wood | Light source + passive healing |
| 🧱 **Wall** | 4 wood | Solid barrier — fortify a base |
| 📦 **Chest** | 5 wood | Persistent storage |

*Bare fists deal 8 damage — an axe nearly doubles that.*

### 🌙 Day & night cycle

A full cycle runs every three minutes. Nights fall genuinely dark: visibility
collapses to a bubble around you, punched open by any campfire you've built.
Wolves see **much** farther after sundown, so darkness is a real threat rather
than a palette swap.

### ⚔️ Combat

Two enemy types with distinct AI, speed, and aggression. Crabs patrol the sand;
wolves hunt the forest isle — faster, harder-hitting, with eyes that glow at
night. Both wander until they spot you, then chase and strike.

### ⛵ Sailing

Build a raft, board it at any shoreline, and cross open water. Step onto land and
you disembark automatically.

### 🗺️ Live minimap

All three islands, your heading, your structures, and live enemy positions at a
glance.

### 💾 Autosave

Progress persists to `localStorage` every 5 seconds and on tab close — position,
vitals, inventory, harvested resources, built structures, and time of day all
survive a refresh.

## Controls

| Input | Action |
| :-- | :-- |
| <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> / arrows | Move |
| <kbd>E</kbd> | Open the context action wheel |
| <kbd>1</kbd> – <kbd>4</kbd> | Pick a wheel action (or click it) |
| <kbd>Space</kbd> | Attack |
| <kbd>Esc</kbd> | Close wheel / chest |

The action wheel is **contextual** — it only offers what's valid where you stand.
Next to a tree you get *Chop*; at the shore, *Drink* and *Build Raft*; facing
open ground, *Build Wall* and *Build Chest*.

## Getting started

```bash
git clone https://github.com/arafatomer66/castoff.git
cd castoff
npm install
npm start
```

Then open **http://localhost:4200**.

```bash
npm run build         # production build
npm run build:pages   # build for GitHub Pages (sets base href)
```

**Requires Node 24+.**

## Architecture

The core design decision: **Angular renders the UI, raw Canvas renders the
world.** Pushing 10,000 tiles through change detection every frame would be
pointless overhead — so the game loop lives in plain TypeScript classes, and only
the state the HUD actually cares about crosses into Angular, as signals.

```
src/app/game/
├── game-engine.service.ts   # Game loop, rendering, signal bridge to the UI
├── core/
│   ├── camera.ts            # Viewport follow + world→screen transform
│   ├── input.ts             # Key state + edge detection
│   └── util.ts              # Deterministic hash, clamp, lerp, colour
├── world/
│   ├── tilemap.ts           # Procedural archipelago generation
│   ├── world.ts             # Spatial buckets, collision, resource scatter
│   ├── actions.ts           # Context-sensitive action wheel builder
│   ├── resource-node.ts     # Trees, rocks, berry bushes
│   ├── structure.ts         # Campfires, walls, chests
│   └── tile-types.ts        # Terrain palette + walkability
├── entities/
│   ├── player.ts            # Position, vitals, inventory
│   └── enemy.ts             # Crab & wolf state
├── combat/combat.ts         # Weapon tiers, enemy AI, damage resolution
├── persistence.ts           # localStorage save/load
├── game-canvas/             # Canvas host component
└── hud/                     # Stats, hotbar, action wheel, minimap, chest
```

### Notable implementation details

- **Deterministic generation** — a hash function seeds terrain and resource
  placement, so the same world regenerates identically on every load. Saves need
  only store *deltas* (what you harvested), never the whole map.
- **Spatial bucketing** — resource nodes are indexed by tile, keeping proximity
  queries O(nearby) instead of scanning every node each frame.
- **Cached minimap terrain** — rasterized once at 1px-per-tile and blitted per
  frame, rather than re-walking 10,000 tiles.
- **Composite-op lighting** — night is a dark overlay with light sources punched
  out via `destination-out`, giving soft radial falloff cheaply.
- **Zero game dependencies** — every sprite is drawn with Canvas primitives.
  Nothing but Angular itself is installed.

## Deployment

Pushing to `main` triggers a GitHub Actions workflow that builds the app and
publishes it to GitHub Pages. It's a fully static bundle with no backend, so the
whole game ships as a handful of files.

## Roadmap

- [ ] More biomes and a larger archipelago
- [ ] Tool durability and higher tiers
- [ ] Cookable food and a crafting bench
- [ ] Mobile touch controls
- [ ] Ambient audio and effects

## License

MIT — do what you like with it.

---

<div align="center">
<sub>Built with Angular, Canvas, and no game engine whatsoever.</sub>
</div>

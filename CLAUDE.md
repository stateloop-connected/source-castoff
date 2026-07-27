# CLAUDE.md

Guidance for Claude Code when working in this repo.

## What this is

Castoff — a top-down open-world survival game running entirely in the browser.
Angular 22 + raw Canvas 2D, **no game engine and no third-party game libraries**.
Every sprite is drawn with Canvas primitives; the only dependency is Angular
itself. Keep it that way unless there's a strong reason not to.

## Commands

```bash
npm start             # dev server on :4200
npm run build         # production build
npm run build:pages   # build for GitHub Pages (sets --base-href /castoff/)
npm test              # vitest, single run via `ng test --watch=false`
npx tsc --noEmit -p tsconfig.app.json   # typecheck only
```

Requires **Node 24+**. Verify changes with `npm run build` *and* the typecheck —
the Angular build alone won't surface every type error in templates.

## Architecture

**The central decision: Angular renders the UI, raw Canvas renders the world.**

Pushing 10,000 tiles through change detection every frame would be pointless
overhead. So the game loop lives in plain TypeScript classes driven by
`requestAnimationFrame`, and only the state the HUD actually needs crosses into
Angular — as signals on `GameEngineService`.

```
src/app/game/
├── game-engine.service.ts   # Game loop, all rendering, signal bridge to the UI
├── core/                    # camera.ts, input.ts, util.ts
├── world/                   # tilemap, world, actions, resource-node, structure, tile-types
├── entities/                # player.ts, enemy.ts
├── combat/combat.ts         # Weapon tiers, enemy AI, damage resolution
├── persistence.ts           # localStorage save/load
├── game-canvas/             # Canvas host component
└── hud/                     # stats-bar, hotbar, radial-menu, minimap, chest-panel, hud-overlay
```

`GameEngineService` is deliberately the fat class — it owns the loop and every
`render*` method. Simulation logic belongs in `world/`, `entities/`, and
`combat/`; the service orchestrates and draws.

## Conventions

- **Signals are the only UI boundary.** HUD components read
  `engine.someSignal()`. Never reach into `engine['player']` from a template.
  New HUD state means a new signal, set inside `syncSignals()`.
- **Rendering is per-frame and immediate.** No retained scene graph. Draw order
  in `render()` is terrain → nodes → structures → enemies → player → overlays.
- **Comment the non-obvious only.** Existing comments explain *why*
  (compositing tricks, ordering constraints, save-compat), never *what*.

## Gotchas worth knowing

- **Adding an `Inventory` field touches several places**: the interface and its
  cost constant in `entities/player.ts`, the default literal in `Player`, the
  `signal<Inventory>` default in `GameEngineService`, an action in
  `world/actions.ts`, and usually a badge in the hotbar. Missing the signal
  default is a compile error; missing the others is silent.
- **Save compatibility**: `applySave` merges the saved inventory *over* the
  defaults rather than replacing it, so older saves missing a newer field don't
  restore it as `undefined` (which turns into `NaN` on the first `+= 1`). Keep
  that merge. Bump `SAVE_KEY` in `persistence.ts` only for genuinely breaking
  shape changes.
- **World generation is deterministic** (`hash2D` in `core/util.ts`). Same world
  every load, which is why saves store only *deltas* — harvested/removed nodes
  and built structures — not the map. Don't introduce `Math.random()` into
  worldgen or saves will desync. (`Math.random()` in enemy *wander* is fine;
  that isn't persisted.)
- **The radial menu has exactly 4 slots** but there are 12+ candidate actions.
  `buildActionsForPlayer` fills slots in array order, so **candidate order is
  priority order** — put situational/urgent actions above crafting.
- **GitHub Pages needs the base href.** Deploy via `npm run build:pages`, not
  `npm run build`. Wrong base href → HTML loads, every asset 404s. If the repo is
  ever renamed, update the script *and* the README links.
- **Canvas must not be `image-rendering: pixelated`.** We draw smooth vector
  shapes, not upscaled sprite art; that rule made everything look blocky.

## Network caveat (this machine)

`api.github.com` is frequently unreachable from this network while general
internet is fine. Practical effects:

- `git push` works but may need several retries.
- `gh` API commands (`gh run list`, `gh workflow run`) usually time out.
- To re-trigger the deploy workflow, push an empty commit
  (`git commit --allow-empty`) rather than using `gh workflow run`.

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, which builds and
publishes to GitHub Pages. Live at https://arafatomer66.github.io/castoff/.
Pages is configured with `build_type: workflow` — enable Pages *before* the
first push, or that run fails at `configure-pages`.

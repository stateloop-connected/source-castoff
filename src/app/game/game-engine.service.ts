import { Injectable, signal } from '@angular/core';
import { Camera } from './core/camera';
import { InputManager } from './core/input';
import { clamp, hash2D, shadeColor } from './core/util';
import {
  ATTACK_FLASH_DURATION,
  ENEMY_COUNTS,
  ENEMY_RESPAWN_DELAY,
  getEquippedWeapon,
  HIT_FLASH_DURATION,
  PLAYER_ATTACK_COOLDOWN,
  playerAttack,
  spawnAllEnemies,
  spawnEnemiesOfKind,
  updateEnemy,
  WeaponKind,
} from './combat/combat';
import { Enemy, EnemyKind } from './entities/enemy';
import { Player, Inventory } from './entities/player';
import { saveGame, loadGame, SaveData } from './persistence';
import { ResourceNode, ResourceType } from './world/resource-node';
import { Structure } from './world/structure';
import { TILE_BASE_COLOR, TILE_DECOR_COLOR, TILE_SIZE, TileType } from './world/tile-types';
import { Tile } from './world/tilemap';
import { World } from './world/world';
import { buildActionsForPlayer, INTERACT_RADIUS, RadialAction, RadialSlot } from './world/actions';

const WORLD_COLS = 100;
const WORLD_ROWS = 100;
const TOTAL_ENEMY_TARGET = ENEMY_COUNTS.crab + ENEMY_COUNTS.wolf;

const THIRST_DRAIN_PER_SEC = 1.4;
const HUNGER_DRAIN_PER_SEC = 1.0;
const STARVE_DAMAGE_PER_SEC = 3;
const REGEN_PER_SEC = 1;
const CAMPFIRE_REGEN_PER_SEC = 1.5;

const DAY_LENGTH_SECONDS = 180;
const NIGHT_MAX_ALPHA = 0.72;
const CAMPFIRE_LIGHT_RADIUS = 120;
const PLAYER_LIGHT_RADIUS = 70;

const AUTOSAVE_INTERVAL_SECONDS = 5;

const NODE_BASE: Record<ResourceType, string> = {
  [ResourceType.Tree]: '#1f4a1a',
  [ResourceType.Rock]: '#98978f',
  [ResourceType.BerryBush]: '#2f5d28',
};

const NODE_HIGHLIGHT: Record<ResourceType, string> = {
  [ResourceType.Tree]: '#437a35',
  [ResourceType.Rock]: '#c7c5ba',
  [ResourceType.BerryBush]: '#4f8a3f',
};

@Injectable({ providedIn: 'root' })
export class GameEngineService {
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private nightCanvas!: HTMLCanvasElement;
  private nightCtx!: CanvasRenderingContext2D;
  private camera!: Camera;
  private world!: World;
  private player!: Player;
  private readonly input = new InputManager();

  private running = false;
  private rafId = 0;
  private lastTime = 0;
  private toastTimeoutId = 0;
  private facingDir: 'up' | 'down' | 'left' | 'right' = 'down';
  private walkPhase = 0;
  private walkAmplitude = 0;

  private enemies: Enemy[] = [];
  private enemyRespawnTimer = ENEMY_RESPAWN_DELAY;
  private playerAttackCooldown = 0;
  private playerAttackFlashTimer = 0;
  private playerHitFlashTimer = 0;

  private timeOfDay = 0.3;
  private darkness = 0;
  private autosaveTimer = AUTOSAVE_INTERVAL_SECONDS;

  private minimapCanvas: HTMLCanvasElement | null = null;
  private minimapCtx: CanvasRenderingContext2D | null = null;
  /** Terrain is static, so it's rasterized once at 1px-per-tile and blitted each frame instead of re-walking 10k tiles. */
  private minimapTerrain: HTMLCanvasElement | null = null;

  readonly health = signal(100);
  readonly maxHealth = signal(100);
  readonly thirst = signal(100);
  readonly maxThirst = signal(100);
  readonly hunger = signal(100);
  readonly maxHunger = signal(100);
  readonly inventory = signal<Inventory>({ wood: 0, stone: 0, food: 0, raft: 0, spear: 0, axe: 0, pickaxe: 0 });

  readonly canInteract = signal(false);
  readonly menuOpen = signal(false);
  readonly menuActions = signal<RadialAction[]>([]);
  readonly toast = signal<string | null>(null);
  readonly gameOver = signal(false);
  readonly isNight = signal(false);
  readonly openChest = signal<Structure | null>(null);
  readonly equippedWeapon = signal<WeaponKind>('fists');

  init(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.nightCanvas = document.createElement('canvas');
    this.nightCtx = this.nightCanvas.getContext('2d')!;
    this.world = new World(WORLD_COLS, WORLD_ROWS);
    this.player = new Player(this.world.widthPx / 2, this.world.heightPx / 2);
    this.enemies = spawnAllEnemies(this.world, this.player);
    this.camera = new Camera(canvas.clientWidth, canvas.clientHeight);
    this.resize();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('beforeunload', this.handleBeforeUnload);

    const saved = loadGame();
    if (saved) this.applySave(saved);

    this.syncSignals();
  }

  private applySave(saved: SaveData): void {
    this.player.x = saved.player.x;
    this.player.y = saved.player.y;
    this.player.health = saved.player.health;
    this.player.thirst = saved.player.thirst;
    this.player.hunger = saved.player.hunger;
    this.player.onRaft = saved.player.onRaft;
    // Merge over the defaults rather than replacing: saves written before a new
    // inventory field existed would otherwise restore it as undefined, and
    // `undefined + 1` silently yields NaN on the first craft.
    this.player.inventory = { ...this.player.inventory, ...saved.player.inventory };

    for (const id of saved.removedNodeIds) {
      const node = this.world.nodes.find((n) => n.id === id);
      if (node) this.world.removeNode(node);
    }
    for (const override of saved.nodeOverrides) {
      const node = this.world.nodes.find((n) => n.id === override.id);
      if (node) node.amount = override.amount;
    }

    for (const s of saved.structures) {
      const structure = this.world.addStructure(s.type, s.x, s.y, s.radius);
      if (s.storage && structure.storage) {
        structure.storage.wood = s.storage.wood;
        structure.storage.stone = s.storage.stone;
        structure.storage.food = s.storage.food;
      }
    }

    this.timeOfDay = saved.timeOfDay;
  }

  private buildSaveData(): SaveData {
    const nodeOverrides = this.world.nodes
      .filter((n) => n.amount < n.maxAmount)
      .map((n) => ({ id: n.id, amount: n.amount }));

    return {
      version: 1,
      player: {
        x: this.player.x,
        y: this.player.y,
        health: this.player.health,
        thirst: this.player.thirst,
        hunger: this.player.hunger,
        onRaft: this.player.onRaft,
        inventory: { ...this.player.inventory },
      },
      nodeOverrides,
      removedNodeIds: Array.from(this.world.removedNodeIds),
      structures: this.world.structures.map((s) => ({
        type: s.type,
        x: s.x,
        y: s.y,
        radius: s.radius,
        storage: s.storage ? { ...s.storage } : undefined,
      })),
      timeOfDay: this.timeOfDay,
    };
  }

  private handleBeforeUnload = (): void => {
    saveGame(this.buildSaveData());
  };

  attachMinimap(canvas: HTMLCanvasElement): void {
    this.minimapCanvas = canvas;
    this.minimapCtx = canvas.getContext('2d');
  }

  detachMinimap(): void {
    this.minimapCanvas = null;
    this.minimapCtx = null;
  }

  private buildMinimapTerrain(): void {
    const map = this.world.tilemap;
    const off = document.createElement('canvas');
    off.width = map.cols;
    off.height = map.rows;
    const octx = off.getContext('2d')!;

    for (let ty = 0; ty < map.rows; ty++) {
      for (let tx = 0; tx < map.cols; tx++) {
        const tile = map.getTile(tx, ty);
        if (!tile) continue;
        octx.fillStyle = TILE_BASE_COLOR[tile.type];
        octx.fillRect(tx, ty, 1, 1);
      }
    }
    this.minimapTerrain = off;
  }

  private renderMinimap(): void {
    const canvas = this.minimapCanvas;
    const ctx = this.minimapCtx;
    if (!canvas || !ctx) return;

    // Built on first draw rather than at attach time, so it never depends on component init ordering.
    if (!this.minimapTerrain) this.buildMinimapTerrain();
    const terrain = this.minimapTerrain;
    if (!terrain) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(terrain, 0, 0, w, h);

    const toMini = (worldX: number, worldY: number) => ({
      x: (worldX / this.world.widthPx) * w,
      y: (worldY / this.world.heightPx) * h,
    });

    for (const s of this.world.structures) {
      const p = toMini(s.x, s.y);
      ctx.fillStyle = s.type === 'campfire' ? '#ffb454' : s.type === 'chest' ? '#e8b25c' : '#8a6a45';
      ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    }

    for (const enemy of this.enemies) {
      const p = toMini(enemy.x, enemy.y);
      ctx.fillStyle = enemy.kind === 'wolf' ? '#d0cfc8' : '#c85a3c';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    const me = toMini(this.player.x, this.player.y);
    ctx.beginPath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.arc(me.x, me.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#1a1410';
    ctx.lineWidth = 1.5;
    ctx.arc(me.x, me.y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const facing = this.facingVector();
    ctx.beginPath();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.moveTo(me.x, me.y);
    ctx.lineTo(me.x + facing.x * 8, me.y + facing.y * 8);
    ctx.stroke();
  }

  private handleResize = (): void => this.resize();

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.parentElement!.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.camera.viewWidth = rect.width;
    this.camera.viewHeight = rect.height;
    this.nightCanvas.width = Math.max(1, Math.round(rect.width));
    this.nightCanvas.height = Math.max(1, Math.round(rect.height));
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private loop = (now: number): void => {
    if (!this.running) return;
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    this.update(dt);
    this.render();
    this.renderMinimap();
    this.input.endFrame();
    this.rafId = requestAnimationFrame(this.loop);
  };

  private update(dt: number): void {
    if (this.gameOver()) return;

    this.timeOfDay = (this.timeOfDay + dt / DAY_LENGTH_SECONDS) % 1;
    this.darkness = this.computeDarkness();
    this.isNight.set(this.darkness > 0.5);

    if (this.openChest()) {
      if (this.input.wasPressed('Escape')) this.closeChest();
      return;
    }

    if (this.input.wasPressed('Escape') && this.menuOpen()) {
      this.menuOpen.set(false);
    }
    if (this.input.wasPressed('KeyE')) {
      if (this.menuOpen()) {
        this.menuOpen.set(false);
      } else if (this.canInteract()) {
        this.menuActions.set(buildActionsForPlayer(this.world, this.player, this.facingVector()));
        this.menuOpen.set(true);
      }
    }
    if (this.menuOpen()) {
      this.maybeExecuteHotkey('Digit1', 'top-left');
      this.maybeExecuteHotkey('Digit2', 'top-right');
      this.maybeExecuteHotkey('Digit3', 'left');
      this.maybeExecuteHotkey('Digit4', 'right');
      return;
    }

    this.updateMovement(dt);
    this.updateCombat(dt);
    this.updateVitals(dt);
    this.camera.follow(this.player.x, this.player.y, this.world.widthPx, this.world.heightPx);

    const nearby = buildActionsForPlayer(this.world, this.player, this.facingVector());
    this.canInteract.set(nearby.length > 0);

    this.autosaveTimer -= dt;
    if (this.autosaveTimer <= 0) {
      this.autosaveTimer = AUTOSAVE_INTERVAL_SECONDS;
      saveGame(this.buildSaveData());
    }
  }

  private computeDarkness(): number {
    const angle = this.timeOfDay * Math.PI * 2;
    return clamp((1 + Math.cos(angle)) / 2, 0, 1);
  }

  private facingVector(): { x: number; y: number } {
    switch (this.facingDir) {
      case 'up':
        return { x: 0, y: -1 };
      case 'down':
        return { x: 0, y: 1 };
      case 'left':
        return { x: -1, y: 0 };
      case 'right':
        return { x: 1, y: 0 };
    }
  }

  private maybeExecuteHotkey(code: string, slot: RadialSlot): void {
    if (!this.input.wasPressed(code)) return;
    const action = this.menuActions().find((a) => a.slot === slot);
    if (action) this.selectAction(action);
  }

  private updateMovement(dt: number): void {
    const move = this.input.getMoveVector();
    const moving = move.x !== 0 || move.y !== 0;

    if (moving) {
      this.facingDir =
        Math.abs(move.x) > Math.abs(move.y) ? (move.x > 0 ? 'right' : 'left') : move.y > 0 ? 'down' : 'up';

      const dx = move.x * this.player.speed * dt;
      const dy = move.y * this.player.speed * dt;
      const allowWater = this.player.onRaft;
      const newX = this.player.x + dx;
      if (this.world.isWalkableWorld(newX, this.player.y, this.player.radius, allowWater)) {
        this.player.x = newX;
      }
      const newY = this.player.y + dy;
      if (this.world.isWalkableWorld(this.player.x, newY, this.player.radius, allowWater)) {
        this.player.y = newY;
      }
    }

    if (this.player.onRaft) {
      const tile = this.world.tilemap.getTileAtWorld(this.player.x, this.player.y);
      if (tile && tile.type !== TileType.Water) this.player.onRaft = false;
    }

    this.walkAmplitude = clamp(this.walkAmplitude + (moving ? 1 : -1) * dt * 8, 0, 1);
    if (moving) this.walkPhase += dt * 9;
  }

  private updateCombat(dt: number): void {
    if (this.playerAttackCooldown > 0) this.playerAttackCooldown -= dt;
    if (this.playerAttackFlashTimer > 0) this.playerAttackFlashTimer = Math.max(0, this.playerAttackFlashTimer - dt);
    if (this.playerHitFlashTimer > 0) this.playerHitFlashTimer = Math.max(0, this.playerHitFlashTimer - dt);

    if (this.input.wasPressed('Space') && this.playerAttackCooldown <= 0) {
      this.playerAttackCooldown = PLAYER_ATTACK_COOLDOWN;
      this.playerAttackFlashTimer = ATTACK_FLASH_DURATION;
      const weapon = getEquippedWeapon(this.player);
      const { killed } = playerAttack(this.player, this.facingDir, this.enemies, weapon);
      for (const enemy of killed) {
        this.enemies = this.enemies.filter((e) => e.id !== enemy.id);
        const foodGain = enemy.kind === 'wolf' ? 2 : 1;
        this.player.inventory.food += foodGain;
        this.syncSignals();
        const name = enemy.kind === 'wolf' ? 'Wolf' : 'Crab';
        this.showToast(`${name} defeated (+${foodGain} food)`);
      }
    }

    for (const enemy of this.enemies) {
      const damage = updateEnemy(enemy, this.player, this.world, dt, this.darkness);
      if (damage > 0) this.damagePlayer(damage);
    }

    if (this.enemies.length < TOTAL_ENEMY_TARGET) {
      this.enemyRespawnTimer -= dt;
      if (this.enemyRespawnTimer <= 0) {
        this.enemyRespawnTimer = ENEMY_RESPAWN_DELAY;
        (Object.keys(ENEMY_COUNTS) as EnemyKind[]).forEach((kind) => {
          const current = this.enemies.filter((e) => e.kind === kind).length;
          const missing = ENEMY_COUNTS[kind] - current;
          if (missing > 0) {
            this.enemies.push(...spawnEnemiesOfKind(this.world, kind, missing, this.player, this.enemies));
          }
        });
      }
    }
  }

  private isNearCampfire(): boolean {
    return !!this.world.structures.find(
      (s) => s.type === 'campfire' && Math.hypot(s.x - this.player.x, s.y - this.player.y) <= s.radius,
    );
  }

  private damagePlayer(amount: number): void {
    this.player.health = clamp(this.player.health - amount, 0, this.player.maxHealth);
    this.playerHitFlashTimer = HIT_FLASH_DURATION;
    if (this.player.health <= 0) this.gameOver.set(true);
    this.syncSignals();
  }

  private updateVitals(dt: number): void {
    const p = this.player;
    p.thirst = clamp(p.thirst - THIRST_DRAIN_PER_SEC * dt, 0, p.maxThirst);
    p.hunger = clamp(p.hunger - HUNGER_DRAIN_PER_SEC * dt, 0, p.maxHunger);

    if (p.thirst <= 0 || p.hunger <= 0) {
      p.health = clamp(p.health - STARVE_DAMAGE_PER_SEC * dt, 0, p.maxHealth);
    } else if (p.thirst > 50 && p.hunger > 50) {
      p.health = clamp(p.health + REGEN_PER_SEC * dt, 0, p.maxHealth);
    } else if (this.isNearCampfire()) {
      p.health = clamp(p.health + CAMPFIRE_REGEN_PER_SEC * dt, 0, p.maxHealth);
    }

    if (p.health <= 0) {
      this.gameOver.set(true);
    }
    this.syncSignals();
  }

  private syncSignals(): void {
    this.health.set(this.player.health);
    this.thirst.set(this.player.thirst);
    this.hunger.set(this.player.hunger);
    this.inventory.set({ ...this.player.inventory });
    this.equippedWeapon.set(getEquippedWeapon(this.player));
  }

  selectAction(action: RadialAction): void {
    const message = action.execute();
    this.syncSignals();
    this.menuOpen.set(false);
    if (action.targetChest) {
      this.openChest.set(action.targetChest);
    } else {
      this.showToast(message);
    }
  }

  cancelMenu(): void {
    this.menuOpen.set(false);
  }

  closeChest(): void {
    this.openChest.set(null);
  }

  depositToChest(resource: 'wood' | 'stone' | 'food', amount: number): void {
    const chest = this.openChest();
    if (!chest?.storage) return;
    const move = Math.min(amount, this.player.inventory[resource]);
    if (move <= 0) return;
    this.player.inventory[resource] -= move;
    chest.storage[resource] += move;
    this.syncSignals();
    this.openChest.set({ ...chest });
  }

  withdrawFromChest(resource: 'wood' | 'stone' | 'food', amount: number): void {
    const chest = this.openChest();
    if (!chest?.storage) return;
    const move = Math.min(amount, chest.storage[resource]);
    if (move <= 0) return;
    chest.storage[resource] -= move;
    this.player.inventory[resource] += move;
    this.syncSignals();
    this.openChest.set({ ...chest });
  }

  eatFood(): void {
    if (this.player.inventory.food <= 0) return;
    this.player.inventory.food -= 1;
    this.player.hunger = clamp(this.player.hunger + 25, 0, this.player.maxHunger);
    this.syncSignals();
    this.showToast('Ate berries (+25 hunger)');
  }

  private showToast(message: string): void {
    if (!message) return;
    this.toast.set(message);
    window.clearTimeout(this.toastTimeoutId);
    this.toastTimeoutId = window.setTimeout(() => this.toast.set(null), 1800);
  }

  restart(): void {
    this.player = new Player(this.world.widthPx / 2, this.world.heightPx / 2);
    this.gameOver.set(false);
    this.menuOpen.set(false);
    this.syncSignals();
    saveGame(this.buildSaveData());
  }

  private render(): void {
    const ctx = this.ctx;
    const cam = this.camera;
    ctx.clearRect(0, 0, cam.viewWidth, cam.viewHeight);

    const startTx = Math.max(0, Math.floor(cam.x / TILE_SIZE) - 1);
    const endTx = Math.min(this.world.tilemap.cols - 1, Math.ceil((cam.x + cam.viewWidth) / TILE_SIZE) + 1);
    const startTy = Math.max(0, Math.floor(cam.y / TILE_SIZE) - 1);
    const endTy = Math.min(this.world.tilemap.rows - 1, Math.ceil((cam.y + cam.viewHeight) / TILE_SIZE) + 1);

    for (let ty = startTy; ty <= endTy; ty++) {
      for (let tx = startTx; tx <= endTx; tx++) {
        const tile = this.world.tilemap.getTile(tx, ty);
        if (!tile) continue;
        const screen = cam.worldToScreen(tx * TILE_SIZE, ty * TILE_SIZE);
        const sx = Math.floor(screen.x);
        const sy = Math.floor(screen.y);
        ctx.fillStyle = TILE_BASE_COLOR[tile.type];
        ctx.fillRect(sx, sy, TILE_SIZE, TILE_SIZE);
        this.renderShoreline(tile, tx, ty, sx, sy);
        this.renderTileDecor(tile, tx, ty, sx, sy);
      }
    }

    for (const node of this.world.nodes) {
      if (
        node.x < cam.x - 60 ||
        node.x > cam.x + cam.viewWidth + 60 ||
        node.y < cam.y - 60 ||
        node.y > cam.y + cam.viewHeight + 60
      ) {
        continue;
      }
      this.renderNode(node);
    }

    for (const structure of this.world.structures) {
      if (
        structure.x < cam.x - 60 ||
        structure.x > cam.x + cam.viewWidth + 60 ||
        structure.y < cam.y - 60 ||
        structure.y > cam.y + cam.viewHeight + 60
      ) {
        continue;
      }
      this.renderStructure(structure);
    }

    for (const enemy of this.enemies) {
      if (
        enemy.x < cam.x - 60 ||
        enemy.x > cam.x + cam.viewWidth + 60 ||
        enemy.y < cam.y - 60 ||
        enemy.y > cam.y + cam.viewHeight + 60
      ) {
        continue;
      }
      this.renderEnemy(enemy);
    }

    if (this.canInteract() && !this.menuOpen()) {
      const screen = cam.worldToScreen(this.player.x, this.player.y);
      ctx.beginPath();
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.arc(screen.x, screen.y, INTERACT_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    this.renderPlayer();

    if (this.playerHitFlashTimer > 0) {
      const alpha = (this.playerHitFlashTimer / HIT_FLASH_DURATION) * 0.35;
      ctx.fillStyle = `rgba(200, 30, 30, ${alpha})`;
      ctx.fillRect(0, 0, cam.viewWidth, cam.viewHeight);
    }

    this.renderNightOverlay();
  }

  private renderNightOverlay(): void {
    if (this.darkness <= 0.02) return;
    const cam = this.camera;
    const nctx = this.nightCtx;

    nctx.globalCompositeOperation = 'source-over';
    nctx.clearRect(0, 0, cam.viewWidth, cam.viewHeight);
    nctx.fillStyle = `rgba(8, 12, 35, ${this.darkness * NIGHT_MAX_ALPHA})`;
    nctx.fillRect(0, 0, cam.viewWidth, cam.viewHeight);

    nctx.globalCompositeOperation = 'destination-out';
    const punchLight = (screenX: number, screenY: number, radius: number) => {
      const gradient = nctx.createRadialGradient(screenX, screenY, 0, screenX, screenY, radius);
      gradient.addColorStop(0, 'rgba(0,0,0,1)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      nctx.fillStyle = gradient;
      nctx.beginPath();
      nctx.arc(screenX, screenY, radius, 0, Math.PI * 2);
      nctx.fill();
    };

    for (const structure of this.world.structures) {
      if (structure.type !== 'campfire') continue;
      const screen = cam.worldToScreen(structure.x, structure.y);
      if (screen.x < -160 || screen.x > cam.viewWidth + 160 || screen.y < -160 || screen.y > cam.viewHeight + 160) {
        continue;
      }
      punchLight(screen.x, screen.y, CAMPFIRE_LIGHT_RADIUS);
    }

    const playerScreen = cam.worldToScreen(this.player.x, this.player.y);
    punchLight(playerScreen.x, playerScreen.y, PLAYER_LIGHT_RADIUS);

    nctx.globalCompositeOperation = 'source-over';
    this.ctx.drawImage(this.nightCanvas, 0, 0, cam.viewWidth, cam.viewHeight);
  }

  private renderStructure(structure: Structure): void {
    if (structure.type === 'wall') {
      this.renderWall(structure);
    } else if (structure.type === 'chest') {
      this.renderChest(structure);
    } else {
      this.renderCampfire(structure);
    }
  }

  private renderWall(structure: Structure): void {
    const ctx = this.ctx;
    const screen = this.camera.worldToScreen(structure.x, structure.y);
    const size = structure.radius * 1.7;

    this.renderShadow(screen.x, screen.y, structure.radius);
    this.roundRectPath(screen.x - size / 2, screen.y - size / 2, size, size, 3);
    ctx.fillStyle = '#8a6a45';
    ctx.fill();
    ctx.strokeStyle = '#5a3d24';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(90, 61, 36, 0.6)';
    ctx.lineWidth = 1;
    const half = size / 2;
    ctx.beginPath();
    ctx.moveTo(screen.x - half, screen.y);
    ctx.lineTo(screen.x + half, screen.y);
    ctx.moveTo(screen.x - half / 2, screen.y - half);
    ctx.lineTo(screen.x - half / 2, screen.y);
    ctx.moveTo(screen.x + half / 2, screen.y);
    ctx.lineTo(screen.x + half / 2, screen.y + half);
    ctx.stroke();
  }

  private renderChest(structure: Structure): void {
    const ctx = this.ctx;
    const screen = this.camera.worldToScreen(structure.x, structure.y);
    const r = structure.radius;

    this.renderShadow(screen.x, screen.y, r);
    this.roundRectPath(screen.x - r, screen.y - r * 0.8, r * 2, r * 1.6, 3);
    ctx.fillStyle = '#a97a45';
    ctx.fill();
    ctx.strokeStyle = '#5a3d24';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.strokeStyle = '#5a3d24';
    ctx.lineWidth = 1.5;
    ctx.moveTo(screen.x - r, screen.y - r * 0.15);
    ctx.lineTo(screen.x + r, screen.y - r * 0.15);
    ctx.stroke();

    ctx.beginPath();
    ctx.fillStyle = '#e8b25c';
    ctx.arc(screen.x, screen.y - r * 0.15, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }

  private renderCampfire(structure: Structure): void {
    const ctx = this.ctx;
    const screen = this.camera.worldToScreen(structure.x, structure.y);

    this.renderShadow(screen.x, screen.y, 14);

    const glowRadius = 30 + Math.sin(this.lastTime / 140) * 3;
    const glow = ctx.createRadialGradient(screen.x, screen.y, 0, screen.x, screen.y, glowRadius);
    glow.addColorStop(0, 'rgba(255, 170, 80, 0.35)');
    glow.addColorStop(1, 'rgba(255, 170, 80, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(screen.x, screen.y, glowRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#5a3d24';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(screen.x - 10, screen.y + 8);
    ctx.lineTo(screen.x + 8, screen.y - 6);
    ctx.moveTo(screen.x + 10, screen.y + 8);
    ctx.lineTo(screen.x - 8, screen.y - 6);
    ctx.stroke();

    const flicker = 0.8 + Math.sin(this.lastTime / 90) * 0.15;
    ctx.beginPath();
    ctx.fillStyle = '#e8811f';
    ctx.moveTo(screen.x, screen.y - 16 * flicker);
    ctx.quadraticCurveTo(screen.x + 8, screen.y - 2, screen.x, screen.y + 6);
    ctx.quadraticCurveTo(screen.x - 8, screen.y - 2, screen.x, screen.y - 16 * flicker);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = '#ffd166';
    ctx.moveTo(screen.x, screen.y - 9 * flicker);
    ctx.quadraticCurveTo(screen.x + 4, screen.y - 1, screen.x, screen.y + 4);
    ctx.quadraticCurveTo(screen.x - 4, screen.y - 1, screen.x, screen.y - 9 * flicker);
    ctx.fill();
  }

  private renderEnemy(enemy: Enemy): void {
    if (enemy.kind === 'wolf') {
      this.renderWolf(enemy);
    } else {
      this.renderCrab(enemy);
    }

    if (enemy.health < enemy.maxHealth) {
      const screen = this.camera.worldToScreen(enemy.x, enemy.y);
      const barW = enemy.radius * 1.8;
      const barY = screen.y - enemy.radius - 10;
      const ctx = this.ctx;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.fillRect(screen.x - barW / 2, barY, barW, 4);
      ctx.fillStyle = '#d1354f';
      ctx.fillRect(screen.x - barW / 2, barY, barW * (enemy.health / enemy.maxHealth), 4);
    }
  }

  private renderCrab(enemy: Enemy): void {
    const ctx = this.ctx;
    const screen = this.camera.worldToScreen(enemy.x, enemy.y);
    const r = enemy.radius;
    const flash = enemy.hitFlashTimer > 0;

    this.renderShadow(screen.x, screen.y, r);

    const shell = flash ? '#f2b8ac' : '#b3402c';
    const shellShade = flash ? '#e08f80' : '#7a2a1c';

    ctx.beginPath();
    ctx.fillStyle = shell;
    ctx.ellipse(screen.x, screen.y, r, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = shellShade;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const fx = enemy.facing.x;
    const fy = enemy.facing.y;
    const px = -fy;
    const py = fx;

    for (const side of [-1, 1]) {
      const cx = screen.x + fx * r * 0.7 + px * side * r * 0.55;
      const cy = screen.y + fy * r * 0.55 + py * side * r * 0.55;
      ctx.beginPath();
      ctx.fillStyle = shellShade;
      ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const side of [-1, 1]) {
      const ex = screen.x + fx * r * 0.55 + px * side * r * 0.25;
      const ey = screen.y + fy * r * 0.55 + py * side * r * 0.25;
      ctx.beginPath();
      ctx.fillStyle = '#1a1410';
      ctx.arc(ex, ey, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private renderWolf(enemy: Enemy): void {
    const ctx = this.ctx;
    const screen = this.camera.worldToScreen(enemy.x, enemy.y);
    const r = enemy.radius;
    const flash = enemy.hitFlashTimer > 0;
    const fx = enemy.facing.x;
    const fy = enemy.facing.y;
    const px = -fy;
    const py = fx;

    this.renderShadow(screen.x, screen.y, r);

    const fur = flash ? '#e8dcd4' : '#5a5450';
    const furShade = flash ? '#d8c8bc' : '#3a3632';

    ctx.beginPath();
    ctx.fillStyle = fur;
    ctx.ellipse(screen.x - fx * r * 0.15, screen.y - fy * r * 0.15, r * 1.15, r * 0.68, Math.atan2(fy, fx), 0, Math.PI * 2);
    ctx.fill();

    const snoutX = screen.x + fx * r * 1.05;
    const snoutY = screen.y + fy * r * 1.05;
    ctx.beginPath();
    ctx.fillStyle = furShade;
    ctx.moveTo(snoutX + fx * 7, snoutY + fy * 7);
    ctx.lineTo(snoutX + px * 5, snoutY + py * 5);
    ctx.lineTo(snoutX - px * 5, snoutY - py * 5);
    ctx.closePath();
    ctx.fill();

    for (const side of [-1, 1]) {
      const earX = screen.x - fx * r * 0.3 + px * side * r * 0.5;
      const earY = screen.y - fy * r * 0.3 + py * side * r * 0.5;
      ctx.beginPath();
      ctx.fillStyle = furShade;
      ctx.moveTo(earX, earY);
      ctx.lineTo(earX - fx * 7 + px * side * 3, earY - fy * 7 + py * side * 3);
      ctx.lineTo(earX - fx * 2 - px * side * 4, earY - fy * 2 - py * side * 4);
      ctx.closePath();
      ctx.fill();
    }

    const eyeGlow = this.darkness > 0.3;
    for (const side of [-1, 1]) {
      const ex = screen.x + fx * r * 0.55 + px * side * r * 0.3;
      const ey = screen.y + fy * r * 0.55 + py * side * r * 0.3;
      if (eyeGlow) {
        ctx.beginPath();
        ctx.fillStyle = 'rgba(255, 214, 82, 0.4)';
        ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.fillStyle = eyeGlow ? '#ffd652' : '#1a1410';
      ctx.arc(ex, ey, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Draws a soft edge line where a tile borders a different terrain type, so coastlines read as shorelines rather than raw abutting color blocks. */
  private renderShoreline(tile: Tile, tx: number, ty: number, sx: number, sy: number): void {
    if (tile.type === TileType.Sand) {
      this.drawEdgeIfNeighbor(tx, ty, sx, sy, TileType.Water, 'rgba(255, 255, 255, 0.5)', 2.5);
    } else if (tile.type === TileType.Grass) {
      this.drawEdgeIfNeighbor(tx, ty, sx, sy, TileType.Sand, 'rgba(30, 50, 20, 0.3)', 2.5);
    }
  }

  private drawEdgeIfNeighbor(
    tx: number,
    ty: number,
    sx: number,
    sy: number,
    neighborType: TileType,
    color: string,
    width: number,
  ): void {
    const ctx = this.ctx;
    const map = this.world.tilemap;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;

    if (map.getTile(tx, ty - 1)?.type === neighborType) {
      ctx.beginPath();
      ctx.moveTo(sx, sy + width / 2);
      ctx.lineTo(sx + TILE_SIZE, sy + width / 2);
      ctx.stroke();
    }
    if (map.getTile(tx, ty + 1)?.type === neighborType) {
      ctx.beginPath();
      ctx.moveTo(sx, sy + TILE_SIZE - width / 2);
      ctx.lineTo(sx + TILE_SIZE, sy + TILE_SIZE - width / 2);
      ctx.stroke();
    }
    if (map.getTile(tx - 1, ty)?.type === neighborType) {
      ctx.beginPath();
      ctx.moveTo(sx + width / 2, sy);
      ctx.lineTo(sx + width / 2, sy + TILE_SIZE);
      ctx.stroke();
    }
    if (map.getTile(tx + 1, ty)?.type === neighborType) {
      ctx.beginPath();
      ctx.moveTo(sx + TILE_SIZE - width / 2, sy);
      ctx.lineTo(sx + TILE_SIZE - width / 2, sy + TILE_SIZE);
      ctx.stroke();
    }
  }

  private renderTileDecor(tile: Tile, tx: number, ty: number, sx: number, sy: number): void {
    const ctx = this.ctx;
    if (tile.type === TileType.Grass && tile.variant < 0.16) {
      const ox = hash2D(tx * 7 + 3, ty * 13 + 1) * (TILE_SIZE - 12) + 6;
      const oy = hash2D(tx * 13 + 5, ty * 7 + 9) * (TILE_SIZE - 12) + 6;
      ctx.fillStyle = TILE_DECOR_COLOR[TileType.Grass];
      ctx.fillRect(sx + ox - 2, sy + oy - 4, 2, 6);
      ctx.fillRect(sx + ox + 1, sy + oy - 3, 2, 5);
    } else if (tile.type === TileType.Sand && tile.variant > 0.88) {
      const ox = hash2D(tx * 9 + 2, ty * 5 + 4) * (TILE_SIZE - 8) + 4;
      const oy = hash2D(tx * 5 + 8, ty * 9 + 2) * (TILE_SIZE - 8) + 4;
      ctx.beginPath();
      ctx.fillStyle = TILE_DECOR_COLOR[TileType.Sand];
      ctx.arc(sx + ox, sy + oy, 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (tile.type === TileType.Water && tile.variant > 0.4 && tile.variant < 0.46) {
      const oy = hash2D(tx * 3 + 1, ty * 11 + 6) * (TILE_SIZE - 12) + 6;
      ctx.strokeStyle = TILE_DECOR_COLOR[TileType.Water];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx + 5, sy + oy);
      ctx.lineTo(sx + TILE_SIZE - 5, sy + oy);
      ctx.stroke();
    }
  }

  private renderShadow(screenX: number, screenY: number, radius: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.fillStyle = 'rgba(15, 20, 10, 0.28)';
    ctx.ellipse(screenX, screenY + radius * 0.55, radius * 0.85, radius * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private renderNode(node: ResourceNode): void {
    const ctx = this.ctx;
    const screen = this.camera.worldToScreen(node.x, node.y);
    const depletion = node.amount / node.maxAmount;
    const base = shadeColor(NODE_BASE[node.type], (1 - depletion) * -0.2);
    const highlight = NODE_HIGHLIGHT[node.type];

    this.renderShadow(screen.x, screen.y, node.radius);

    if (node.type === ResourceType.Tree) {
      ctx.fillStyle = '#5a3d24';
      ctx.fillRect(screen.x - 3, screen.y - 2, 6, 12);
      ctx.beginPath();
      ctx.fillStyle = base;
      ctx.arc(screen.x, screen.y - 10, node.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = highlight;
      ctx.arc(screen.x - node.radius * 0.35, screen.y - 10 - node.radius * 0.3, node.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
    } else if (node.type === ResourceType.Rock) {
      ctx.beginPath();
      ctx.fillStyle = base;
      ctx.arc(screen.x, screen.y, node.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.fillStyle = highlight;
      ctx.arc(screen.x - node.radius * 0.3, screen.y - node.radius * 0.3, node.radius * 0.4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.fillStyle = base;
      ctx.arc(screen.x, screen.y, node.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = highlight;
      ctx.arc(screen.x + node.radius * 0.35, screen.y - node.radius * 0.25, node.radius * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d1354f';
      for (let i = 0; i < node.amount; i++) {
        const angle = (i / node.maxAmount) * Math.PI * 2 + 0.4;
        ctx.beginPath();
        ctx.arc(screen.x + Math.cos(angle) * node.radius * 0.55, screen.y + Math.sin(angle) * node.radius * 0.55, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private roundRectPath(x: number, y: number, w: number, h: number, radius: number): void {
    const ctx = this.ctx;
    const r = Math.min(radius, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  private renderPlayer(): void {
    const ctx = this.ctx;
    const screen = this.camera.worldToScreen(this.player.x, this.player.y);
    const r = this.player.radius;

    if (this.player.onRaft) {
      this.renderRaft(screen.x, screen.y, r);
    } else {
      this.renderShadow(screen.x, screen.y, r);
    }

    const stepAmp = r * 0.24 * this.walkAmplitude;
    const legOffset = Math.sin(this.walkPhase) * stepAmp;
    const armSwing = Math.sin(this.walkPhase) * stepAmp * 0.9;
    const bob = -Math.abs(Math.sin(this.walkPhase)) * this.walkAmplitude * r * 0.05;

    ctx.save();
    ctx.translate(screen.x, screen.y);
    if (this.facingDir === 'left') ctx.scale(-1, 1);
    const facing = this.facingDir === 'left' ? 'right' : this.facingDir;
    const attackFlash = this.playerAttackFlashTimer / ATTACK_FLASH_DURATION;
    const weapon = getEquippedWeapon(this.player);
    this.drawHumanoid(r, bob, legOffset, armSwing, facing, attackFlash, weapon);
    ctx.restore();
  }

  private renderRaft(screenX: number, screenY: number, r: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.fillStyle = 'rgba(15, 20, 10, 0.2)';
    ctx.ellipse(screenX, screenY + r * 0.6, r * 1.7, r * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();

    this.roundRectPath(screenX - r * 1.5, screenY - r * 0.9, r * 3, r * 1.8, 6);
    ctx.fillStyle = '#a97a45';
    ctx.fill();
    ctx.strokeStyle = '#6b4a2b';
    ctx.lineWidth = 2;
    ctx.stroke();
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(107, 74, 43, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.moveTo(screenX + i * r * 0.9, screenY - r * 0.9);
      ctx.lineTo(screenX + i * r * 0.9, screenY + r * 0.9);
      ctx.stroke();
    }
  }

  private drawHumanoid(
    r: number,
    bob: number,
    legOffset: number,
    armSwing: number,
    dir: 'up' | 'down' | 'right',
    attackFlash: number,
    weapon: WeaponKind,
  ): void {
    const ctx = this.ctx;
    const skin = '#e8c39e';
    const skinShade = '#c79b6e';
    const shirt = '#3f7a8c';
    const pants = '#39404a';
    const pantsShade = '#272d35';
    const hair = '#3a2a1a';

    const legW = r * 0.3;
    const legH = r * 0.55;
    const legTopY = r * 0.28 + bob;
    const legGap = r * 0.16;

    this.roundRectPath(-legGap - legW, legTopY - legOffset * 0.5, legW, legH, legW * 0.4);
    ctx.fillStyle = pantsShade;
    ctx.fill();
    this.roundRectPath(legGap, legTopY + legOffset * 0.5, legW, legH, legW * 0.4);
    ctx.fillStyle = pants;
    ctx.fill();

    const bodyW = r * 1.05;
    const bodyH = r * 0.95;
    const bodyTopY = -r * 0.35 + bob;

    const armW = r * 0.32;
    const armH = r * 0.68;
    const armY = -r * 0.18 + bob;
    this.roundRectPath(-bodyW / 2 - armW * 0.55, armY - armSwing * 0.5, armW, armH, armW * 0.4);
    ctx.fillStyle = skinShade;
    ctx.fill();
    this.roundRectPath(bodyW / 2 - armW * 0.45, armY + armSwing * 0.5, armW, armH, armW * 0.4);
    ctx.fillStyle = skin;
    ctx.fill();

    this.roundRectPath(-bodyW / 2, bodyTopY, bodyW, bodyH, bodyW * 0.28);
    ctx.fillStyle = shirt;
    ctx.fill();

    const headR = r * 0.7;
    const headY = bodyTopY - headR * 0.65;
    ctx.beginPath();
    ctx.fillStyle = skin;
    ctx.arc(0, headY, headR, 0, Math.PI * 2);
    ctx.fill();

    if (dir === 'up') {
      ctx.beginPath();
      ctx.fillStyle = hair;
      ctx.arc(0, headY, headR * 0.98, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.ellipse(-headR * 0.85, headY, headR * 0.16, headR * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(headR * 0.85, headY, headR * 0.16, headR * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (dir === 'down') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(-headR, headY - headR, headR * 2, headR * 0.85);
      ctx.clip();
      ctx.beginPath();
      ctx.fillStyle = hair;
      ctx.arc(0, headY, headR * 1.02, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#33241a';
      ctx.beginPath();
      ctx.arc(-headR * 0.32, headY + headR * 0.08, headR * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(headR * 0.32, headY + headR * 0.08, headR * 0.11, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#a3714a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, headY + headR * 0.32, headR * 0.28, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.rect(-headR, headY - headR, headR * 1.5, headR * 2);
      ctx.clip();
      ctx.beginPath();
      ctx.fillStyle = hair;
      ctx.arc(0, headY, headR * 1.02, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.fillStyle = skin;
      ctx.arc(headR * 0.92, headY + headR * 0.1, headR * 0.22, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#33241a';
      ctx.beginPath();
      ctx.arc(headR * 0.5, headY + headR * 0.02, headR * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }

    const hasTool = weapon !== 'fists';
    const handX = bodyW / 2 - armW * 0.12;
    const handY = armY + armH * 0.6 + armSwing * 0.5;
    const reachBase = weapon === 'spear' ? r * 1.7 : weapon === 'fists' ? r * 1.0 : r * 1.4;
    const reach = reachBase + attackFlash * (hasTool ? 10 : 6);
    let tipX = handX;
    let tipY = handY;
    if (dir === 'right') {
      tipX = handX + reach;
      tipY = handY - r * 0.1;
    } else if (dir === 'up') {
      tipX = handX * 0.4;
      tipY = handY - reach;
    } else {
      tipX = handX * 0.4;
      tipY = handY + reach * 0.6;
    }

    if (hasTool) {
      ctx.strokeStyle = '#8a5a34';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(handX, handY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      const dirX = tipX - handX;
      const dirY = tipY - handY;
      const dirLen = Math.hypot(dirX, dirY) || 1;
      const ux = dirX / dirLen;
      const uy = dirY / dirLen;
      const perpX = -uy;
      const perpY = ux;

      if (weapon === 'spear') {
        ctx.beginPath();
        ctx.fillStyle = '#c7c5ba';
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(tipX - dirX * 0.15 + perpX * 4, tipY - dirY * 0.15 + perpY * 4);
        ctx.lineTo(tipX - dirX * 0.15 - perpX * 4, tipY - dirY * 0.15 - perpY * 4);
        ctx.closePath();
        ctx.fill();
      } else if (weapon === 'axe') {
        const baseX = tipX - dirX * 0.28;
        const baseY = tipY - dirY * 0.28;
        ctx.beginPath();
        ctx.fillStyle = '#c7c5ba';
        ctx.moveTo(baseX, baseY);
        ctx.lineTo(baseX + perpX * 7 + ux * 9, baseY + perpY * 7 + uy * 9);
        ctx.lineTo(tipX + ux * 2, tipY + uy * 2);
        ctx.lineTo(baseX + perpX * 2, baseY + perpY * 2);
        ctx.closePath();
        ctx.fill();
      } else if (weapon === 'pickaxe') {
        ctx.strokeStyle = '#8f8d84';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(tipX - perpX * 8 - ux * 2, tipY - perpY * 8 - uy * 2);
        ctx.lineTo(tipX + perpX * 8 - ux * 2, tipY + perpY * 8 - uy * 2);
        ctx.stroke();
      }
    }

    if (attackFlash > 0) {
      ctx.save();
      ctx.globalAlpha = attackFlash * 0.85;
      ctx.strokeStyle = '#f5f0e6';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(tipX, tipY, r * 0.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    this.input.dispose();
  }
}

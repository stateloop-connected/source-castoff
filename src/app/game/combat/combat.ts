import { distance } from '../core/util';
import { Enemy, EnemyKind } from '../entities/enemy';
import { Player } from '../entities/player';
import { TileType } from '../world/tile-types';
import { FOREST_ISLAND } from '../world/tilemap';
import { World } from '../world/world';

export type FacingDir = 'up' | 'down' | 'left' | 'right';

interface EnemyConfig {
  radius: number;
  maxHealth: number;
  wanderSpeed: number;
  chaseSpeed: number;
  detectRadius: number;
  attackRange: number;
  attackCooldown: number;
  contactDamage: number;
  preferredTile: TileType;
  preferredIsland?: number;
}

export const ENEMY_CONFIG: Record<EnemyKind, EnemyConfig> = {
  crab: {
    radius: 12,
    maxHealth: 30,
    wanderSpeed: 40,
    chaseSpeed: 95,
    detectRadius: 140,
    attackRange: 24,
    attackCooldown: 1.1,
    contactDamage: 8,
    preferredTile: TileType.Sand,
  },
  wolf: {
    radius: 13,
    maxHealth: 45,
    wanderSpeed: 55,
    chaseSpeed: 135,
    detectRadius: 170,
    attackRange: 26,
    attackCooldown: 0.9,
    contactDamage: 13,
    preferredTile: TileType.Grass,
    preferredIsland: FOREST_ISLAND,
  },
};

export const ENEMY_COUNTS: Record<EnemyKind, number> = { crab: 5, wolf: 4 };
export const ENEMY_RESPAWN_DELAY = 30;
const ENEMY_SPAWN_AVOID_RADIUS = 220;
const ENEMY_MIN_SPACING = 90;
/** Wolves see further at night — a nocturnal-predator feel that makes darkness genuinely riskier. */
const WOLF_NIGHT_DETECT_BONUS = 0.6;

export type WeaponKind = 'fists' | 'pickaxe' | 'axe' | 'spear';

interface WeaponStats {
  damage: number;
  range: number;
}

/** Best-owned-tool auto-equips: a dedicated spear beats an axe, which beats a pickaxe, which beats bare hands. */
export const WEAPON_STATS: Record<WeaponKind, WeaponStats> = {
  fists: { damage: 8, range: 40 },
  pickaxe: { damage: 12, range: 44 },
  axe: { damage: 14, range: 46 },
  spear: { damage: 18, range: 58 },
};

export function getEquippedWeapon(player: Player): WeaponKind {
  if (player.inventory.spear > 0) return 'spear';
  if (player.inventory.axe > 0) return 'axe';
  if (player.inventory.pickaxe > 0) return 'pickaxe';
  return 'fists';
}

export const PLAYER_ATTACK_COOLDOWN = 0.45;
export const ATTACK_FLASH_DURATION = 0.18;
export const HIT_FLASH_DURATION = 0.25;

let nextEnemyId = 1;

/** Rejection-samples valid, spaced-out spots matching a kind's preferred biome/terrain. */
export function spawnEnemiesOfKind(
  world: World,
  kind: EnemyKind,
  count: number,
  avoid: { x: number; y: number },
  existing: Enemy[] = [],
): Enemy[] {
  const config = ENEMY_CONFIG[kind];
  const spawned: Enemy[] = [];
  const allPlaced = [...existing, ...spawned];
  let attempts = 0;

  while (spawned.length < count && attempts < count * 100) {
    attempts++;
    const x = Math.random() * world.widthPx;
    const y = Math.random() * world.heightPx;

    if (distance(x, y, avoid.x, avoid.y) < ENEMY_SPAWN_AVOID_RADIUS) continue;
    const tile = world.tilemap.getTileAtWorld(x, y);
    if (!tile || tile.type !== config.preferredTile) continue;
    if (config.preferredIsland !== undefined && tile.islandId !== config.preferredIsland) continue;
    if (!world.isWalkableWorld(x, y, config.radius)) continue;
    if (allPlaced.some((e) => distance(x, y, e.x, e.y) < ENEMY_MIN_SPACING)) continue;

    const enemy = new Enemy(nextEnemyId++, kind, x, y, config.radius, config.maxHealth);
    spawned.push(enemy);
    allPlaced.push(enemy);
  }

  return spawned;
}

export function spawnAllEnemies(world: World, avoid: { x: number; y: number }): Enemy[] {
  const crabs = spawnEnemiesOfKind(world, 'crab', ENEMY_COUNTS.crab, avoid);
  const wolves = spawnEnemiesOfKind(world, 'wolf', ENEMY_COUNTS.wolf, avoid, crabs);
  return [...crabs, ...wolves];
}

function moveToward(enemy: Enemy, targetX: number, targetY: number, speed: number, dt: number, world: World): void {
  const dx = targetX - enemy.x;
  const dy = targetY - enemy.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return;

  const nx = dx / dist;
  const ny = dy / dist;
  enemy.facing = { x: nx, y: ny };

  const stepX = nx * speed * dt;
  const stepY = ny * speed * dt;
  const newX = enemy.x + stepX;
  if (world.isWalkableWorld(newX, enemy.y, enemy.radius)) enemy.x = newX;
  const newY = enemy.y + stepY;
  if (world.isWalkableWorld(enemy.x, newY, enemy.radius)) enemy.y = newY;
}

/** Advances one enemy's simple wander/chase/attack AI. Returns the contact damage dealt this frame (0 if none). */
export function updateEnemy(enemy: Enemy, player: Player, world: World, dt: number, darkness: number): number {
  const config = ENEMY_CONFIG[enemy.kind];
  if (enemy.hitFlashTimer > 0) enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - dt);
  if (enemy.attackCooldownTimer > 0) enemy.attackCooldownTimer = Math.max(0, enemy.attackCooldownTimer - dt);

  const detectRadius = config.detectRadius * (enemy.kind === 'wolf' ? 1 + darkness * WOLF_NIGHT_DETECT_BONUS : 1);
  const distToPlayer = distance(enemy.x, enemy.y, player.x, player.y);

  if (distToPlayer < config.attackRange + enemy.radius + player.radius) {
    enemy.state = 'attack';
    const dx = player.x - enemy.x;
    const dy = player.y - enemy.y;
    const dist = Math.hypot(dx, dy) || 1;
    enemy.facing = { x: dx / dist, y: dy / dist };
    if (enemy.attackCooldownTimer <= 0) {
      enemy.attackCooldownTimer = config.attackCooldown;
      return config.contactDamage;
    }
    return 0;
  }

  if (distToPlayer < detectRadius) {
    enemy.state = 'chase';
    moveToward(enemy, player.x, player.y, config.chaseSpeed, dt, world);
    return 0;
  }

  enemy.state = 'wander';
  if (!enemy.wanderTarget || distance(enemy.x, enemy.y, enemy.wanderTarget.x, enemy.wanderTarget.y) < 6) {
    enemy.wanderPauseTimer -= dt;
    if (enemy.wanderPauseTimer <= 0) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 40 + Math.random() * 80;
      enemy.wanderTarget = { x: enemy.x + Math.cos(angle) * dist, y: enemy.y + Math.sin(angle) * dist };
      enemy.wanderPauseTimer = 2 + Math.random() * 3;
    }
  } else {
    moveToward(enemy, enemy.wanderTarget.x, enemy.wanderTarget.y, config.wanderSpeed, dt, world);
  }
  return 0;
}

function isInFacingArc(dx: number, dy: number, dir: FacingDir): boolean {
  switch (dir) {
    case 'right':
      return dx > -4;
    case 'left':
      return dx < 4;
    case 'down':
      return dy > -4;
    case 'up':
      return dy < 4;
  }
}

/** Applies the player's melee swing to any enemy within range and roughly in front of them. Better tools hit harder and farther. */
export function playerAttack(
  player: Player,
  facingDir: FacingDir,
  enemies: Enemy[],
  weapon: WeaponKind,
): { hit: Enemy[]; killed: Enemy[] } {
  const { damage, range } = WEAPON_STATS[weapon];
  const hit: Enemy[] = [];
  const killed: Enemy[] = [];

  for (const enemy of enemies) {
    const dx = enemy.x - player.x;
    const dy = enemy.y - player.y;
    const dist = Math.hypot(dx, dy);
    if (dist > range + enemy.radius) continue;
    if (!isInFacingArc(dx, dy, facingDir)) continue;

    enemy.health -= damage;
    enemy.hitFlashTimer = 0.15;
    const nx = dx / (dist || 1);
    const ny = dy / (dist || 1);
    enemy.x += nx * 10;
    enemy.y += ny * 10;

    hit.push(enemy);
    if (enemy.health <= 0) killed.push(enemy);
  }

  return { hit, killed };
}

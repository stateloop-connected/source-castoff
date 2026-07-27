import { hash2D, distance } from '../core/util';
import { FOREST_ISLAND, HOME_ISLAND, ROCKY_ISLAND, Tilemap } from './tilemap';
import { TILE_SIZE, TileType, WALKABLE } from './tile-types';
import { ResourceNode, ResourceType, RESOURCE_BLOCKS_MOVEMENT } from './resource-node';
import { Structure, StructureType, STRUCTURE_BLOCKS_MOVEMENT } from './structure';

const TREE_CHANCE = 0.11;
const BERRY_CHANCE = 0.035;
const ROCK_CHANCE = 0.09;
/** Minimum distance (in tiles) enforced between any two nodes so the map doesn't read as a cluttered dot-soup. */
const MIN_NODE_SPACING_TILES = 1.6;

/** Per-island multipliers on the base scatter chances above, giving each island a distinct resource character. */
const BIOME_MULTIPLIER: Record<number, { tree: number; rock: number; berry: number }> = {
  [HOME_ISLAND]: { tree: 1, rock: 1, berry: 1 },
  [ROCKY_ISLAND]: { tree: 0.25, rock: 2.4, berry: 0.4 },
  [FOREST_ISLAND]: { tree: 2.1, rock: 0.3, berry: 1.4 },
};

const NODE_RADIUS: Record<ResourceType, number> = {
  [ResourceType.Tree]: 14,
  [ResourceType.Rock]: 11,
  [ResourceType.BerryBush]: 9,
};

const NODE_MAX_AMOUNT: Record<ResourceType, number> = {
  [ResourceType.Tree]: 5,
  [ResourceType.Rock]: 4,
  [ResourceType.BerryBush]: 3,
};

const MAX_NODE_RADIUS = 14;

function bucketKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

/** Owns the tilemap and scattered resource nodes; answers walkability and proximity queries. */
export class World {
  readonly tilemap: Tilemap;
  readonly nodes: ResourceNode[] = [];
  readonly widthPx: number;
  readonly heightPx: number;

  private readonly nodesByTile = new Map<string, ResourceNode[]>();
  private nextNodeId = 1;

  constructor(cols: number, rows: number) {
    this.tilemap = new Tilemap(cols, rows);
    this.widthPx = this.tilemap.widthPx;
    this.heightPx = this.tilemap.heightPx;
    this.scatterNodes();
  }

  private scatterNodes(): void {
    for (let ty = 0; ty < this.tilemap.rows; ty++) {
      for (let tx = 0; tx < this.tilemap.cols; tx++) {
        const tile = this.tilemap.getTile(tx, ty);
        if (!tile) continue;

        if (!this.isSpaceFree(tx, ty)) continue;

        const biome = BIOME_MULTIPLIER[tile.islandId] ?? { tree: 1, rock: 1, berry: 1 };

        if (tile.type === TileType.Grass) {
          if (hash2D(tx + 1000, ty + 2000) < TREE_CHANCE * biome.tree) {
            this.spawnNode(ResourceType.Tree, tx, ty);
          } else if (hash2D(tx + 3000, ty + 4000) < BERRY_CHANCE * biome.berry) {
            this.spawnNode(ResourceType.BerryBush, tx, ty);
          }
        } else if (tile.type === TileType.Sand) {
          if (hash2D(tx + 5000, ty + 6000) < ROCK_CHANCE * biome.rock) {
            this.spawnNode(ResourceType.Rock, tx, ty);
          }
        }
      }
    }
  }

  private isSpaceFree(tx: number, ty: number): boolean {
    const reach = Math.ceil(MIN_NODE_SPACING_TILES);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const bucket = this.nodesByTile.get(bucketKey(tx + dx, ty + dy));
        if (!bucket || bucket.length === 0) continue;
        for (const node of bucket) {
          const nx = tx * TILE_SIZE;
          const ny = ty * TILE_SIZE;
          if (distance(nx, ny, node.x, node.y) < MIN_NODE_SPACING_TILES * TILE_SIZE) return false;
        }
      }
    }
    return true;
  }

  private spawnNode(type: ResourceType, tx: number, ty: number): void {
    const node: ResourceNode = {
      id: this.nextNodeId++,
      type,
      x: (tx + 0.5) * TILE_SIZE,
      y: (ty + 0.5) * TILE_SIZE,
      radius: NODE_RADIUS[type],
      amount: NODE_MAX_AMOUNT[type],
      maxAmount: NODE_MAX_AMOUNT[type],
    };
    this.nodes.push(node);
    const key = bucketKey(tx, ty);
    const bucket = this.nodesByTile.get(key);
    if (bucket) bucket.push(node);
    else this.nodesByTile.set(key, [node]);
  }

  readonly removedNodeIds = new Set<number>();

  removeNode(node: ResourceNode): void {
    this.removedNodeIds.add(node.id);
    const idx = this.nodes.indexOf(node);
    if (idx !== -1) this.nodes.splice(idx, 1);
    const tx = Math.floor(node.x / TILE_SIZE);
    const ty = Math.floor(node.y / TILE_SIZE);
    const bucket = this.nodesByTile.get(bucketKey(tx, ty));
    if (bucket) {
      const bIdx = bucket.indexOf(node);
      if (bIdx !== -1) bucket.splice(bIdx, 1);
    }
  }

  private collectNodesNear(x: number, y: number, radius: number): ResourceNode[] {
    const reach = radius + MAX_NODE_RADIUS;
    const minTx = Math.floor((x - reach) / TILE_SIZE);
    const maxTx = Math.floor((x + reach) / TILE_SIZE);
    const minTy = Math.floor((y - reach) / TILE_SIZE);
    const maxTy = Math.floor((y + reach) / TILE_SIZE);

    const found: ResourceNode[] = [];
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const bucket = this.nodesByTile.get(bucketKey(tx, ty));
        if (!bucket) continue;
        for (const node of bucket) {
          if (distance(x, y, node.x, node.y) <= radius + node.radius) {
            found.push(node);
          }
        }
      }
    }
    return found;
  }

  findNearestNodeOfType(x: number, y: number, radius: number, type: ResourceType): ResourceNode | undefined {
    let nearest: ResourceNode | undefined;
    let nearestDist = Infinity;
    for (const node of this.collectNodesNear(x, y, radius)) {
      if (node.type !== type || node.amount <= 0) continue;
      const d = distance(x, y, node.x, node.y);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = node;
      }
    }
    return nearest;
  }

  hasWaterNear(x: number, y: number, radius: number): boolean {
    const reach = radius + TILE_SIZE * 0.71;
    const minTx = Math.floor((x - reach) / TILE_SIZE);
    const maxTx = Math.floor((x + reach) / TILE_SIZE);
    const minTy = Math.floor((y - reach) / TILE_SIZE);
    const maxTy = Math.floor((y + reach) / TILE_SIZE);

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const tile = this.tilemap.getTile(tx, ty);
        if (!tile || tile.type !== TileType.Water) continue;
        const cx = (tx + 0.5) * TILE_SIZE;
        const cy = (ty + 0.5) * TILE_SIZE;
        if (distance(x, y, cx, cy) <= reach) return true;
      }
    }
    return false;
  }

  isWalkableWorld(x: number, y: number, radius: number, allowWater = false): boolean {
    const points: Array<[number, number]> = [
      [x, y],
      [x - radius, y],
      [x + radius, y],
      [x, y - radius],
      [x, y + radius],
    ];
    for (const [px, py] of points) {
      const tile = this.tilemap.getTileAtWorld(px, py);
      if (!tile) return false;
      if (!allowWater && !WALKABLE[tile.type]) return false;
    }

    for (const node of this.collectNodesNear(x, y, radius)) {
      if (!RESOURCE_BLOCKS_MOVEMENT[node.type]) continue;
      if (distance(x, y, node.x, node.y) < radius + node.radius) return false;
    }

    for (const structure of this.structures) {
      if (!STRUCTURE_BLOCKS_MOVEMENT[structure.type]) continue;
      if (distance(x, y, structure.x, structure.y) < radius + structure.radius) return false;
    }
    return true;
  }

  private nextStructureId = 1;
  readonly structures: Structure[] = [];

  addStructure(type: StructureType, x: number, y: number, radius: number): Structure {
    const structure: Structure = { id: this.nextStructureId++, type, x, y, radius };
    if (type === 'chest') structure.storage = { wood: 0, stone: 0, food: 0 };
    this.structures.push(structure);
    return structure;
  }

  findNearestStructure(x: number, y: number, radius: number, type: StructureType): Structure | undefined {
    let nearest: Structure | undefined;
    let nearestDist = Infinity;
    for (const structure of this.structures) {
      if (structure.type !== type) continue;
      const d = distance(x, y, structure.x, structure.y);
      if (d <= radius + structure.radius && d < nearestDist) {
        nearestDist = d;
        nearest = structure;
      }
    }
    return nearest;
  }

  hasAnyStructureNear(x: number, y: number, radius: number): boolean {
    return this.structures.some((s) => distance(x, y, s.x, s.y) < radius + s.radius);
  }
}

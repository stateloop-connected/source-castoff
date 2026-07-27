import { hash2D } from '../core/util';
import { TILE_SIZE, TileType } from './tile-types';

export const NO_ISLAND = -1;
export const HOME_ISLAND = 0;
export const ROCKY_ISLAND = 1;
export const FOREST_ISLAND = 2;

export interface Tile {
  type: TileType;
  /** Deterministic 0..1 value used only to decide sparse decorative flecks at render time — not a brightness offset. */
  variant: number;
  /** Which island this land tile belongs to (NO_ISLAND for open water), used to flavor resource scattering per biome. */
  islandId: number;
}

interface IslandDef {
  id: number;
  cx: number;
  cy: number;
  radius: number;
  sandWidth: number;
  wobbleSeed: number;
}

/** Procedurally generates a small open-world archipelago: a home island plus a rocky isle and a forest isle, separated by sailable ocean. */
export class Tilemap {
  readonly tiles: Tile[];
  readonly widthPx: number;
  readonly heightPx: number;
  private readonly islands: IslandDef[];

  constructor(
    public readonly cols: number,
    public readonly rows: number,
  ) {
    this.widthPx = cols * TILE_SIZE;
    this.heightPx = rows * TILE_SIZE;
    this.tiles = new Array(cols * rows);

    const unit = Math.min(cols, rows);
    this.islands = [
      { id: HOME_ISLAND, cx: cols * 0.5, cy: rows * 0.55, radius: unit * 0.24, sandWidth: 4.5, wobbleSeed: 0 },
      { id: ROCKY_ISLAND, cx: cols * 0.8, cy: rows * 0.22, radius: unit * 0.13, sandWidth: 3, wobbleSeed: 11 },
      { id: FOREST_ISLAND, cx: cols * 0.16, cy: rows * 0.78, radius: unit * 0.15, sandWidth: 3.5, wobbleSeed: 23 },
    ];

    this.generate();
  }

  private generate(): void {
    for (let ty = 0; ty < this.rows; ty++) {
      for (let tx = 0; tx < this.cols; tx++) {
        let type = TileType.Water;
        let islandId = NO_ISLAND;

        for (const island of this.islands) {
          const dx = tx - island.cx;
          const dy = ty - island.cy;
          const dist = Math.hypot(dx, dy);
          const angle = Math.atan2(dy, dx);
          const wobble =
            (Math.sin(angle * 3 + island.wobbleSeed) + Math.cos(angle * 5 + island.wobbleSeed) * 0.6) *
            (island.radius * 0.12);
          const edge = island.radius + wobble;

          if (dist <= edge) {
            type = dist > edge - island.sandWidth ? TileType.Sand : TileType.Grass;
            islandId = island.id;
            break;
          }
        }

        const variant = hash2D(tx, ty);
        this.tiles[ty * this.cols + tx] = { type, variant, islandId };
      }
    }
  }

  getTile(tx: number, ty: number): Tile | undefined {
    if (tx < 0 || ty < 0 || tx >= this.cols || ty >= this.rows) return undefined;
    return this.tiles[ty * this.cols + tx];
  }

  getTileAtWorld(x: number, y: number): Tile | undefined {
    return this.getTile(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE));
  }
}

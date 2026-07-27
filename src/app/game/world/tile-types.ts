export const TILE_SIZE = 32;

export enum TileType {
  Water,
  Sand,
  Grass,
}

export const TILE_BASE_COLOR: Record<TileType, string> = {
  [TileType.Water]: '#2e7291',
  [TileType.Sand]: '#dcbb8c',
  [TileType.Grass]: '#57893f',
};

/** Flat accent colors used for sparse decorative flecks drawn on top of a tile — not per-tile brightness noise. */
export const TILE_DECOR_COLOR: Record<TileType, string> = {
  [TileType.Water]: '#5aa9cc',
  [TileType.Sand]: '#b98f5c',
  [TileType.Grass]: '#3f6b2e',
};

export const WALKABLE: Record<TileType, boolean> = {
  [TileType.Water]: false,
  [TileType.Sand]: true,
  [TileType.Grass]: true,
};

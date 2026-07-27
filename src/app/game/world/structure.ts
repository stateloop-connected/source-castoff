export type StructureType = 'campfire' | 'wall' | 'chest';

export const STRUCTURE_BLOCKS_MOVEMENT: Record<StructureType, boolean> = {
  campfire: false,
  wall: true,
  chest: true,
};

export interface ChestStorage {
  wood: number;
  stone: number;
  food: number;
}

export interface Structure {
  id: number;
  type: StructureType;
  x: number;
  y: number;
  radius: number;
  storage?: ChestStorage;
}

export enum ResourceType {
  Tree,
  Rock,
  BerryBush,
}

export const RESOURCE_BLOCKS_MOVEMENT: Record<ResourceType, boolean> = {
  [ResourceType.Tree]: true,
  [ResourceType.Rock]: true,
  [ResourceType.BerryBush]: false,
};

export interface ResourceNode {
  id: number;
  type: ResourceType;
  x: number;
  y: number;
  radius: number;
  amount: number;
  maxAmount: number;
}

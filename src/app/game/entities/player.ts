export interface Inventory {
  wood: number;
  stone: number;
  food: number;
  raft: number;
  spear: number;
  axe: number;
  pickaxe: number;
}

export const RAFT_WOOD_COST = 8;
export const RAFT_STONE_COST = 3;
export const SPEAR_WOOD_COST = 4;
export const SPEAR_STONE_COST = 2;
export const CAMPFIRE_WOOD_COST = 6;
export const AXE_WOOD_COST = 3;
export const PICKAXE_WOOD_COST = 2;
export const PICKAXE_STONE_COST = 2;
export const WALL_WOOD_COST = 4;
export const CHEST_WOOD_COST = 5;

export class Player {
  x: number;
  y: number;
  radius = 13;
  speed = 150;
  onRaft = false;

  health = 100;
  maxHealth = 100;
  thirst = 100;
  maxThirst = 100;
  hunger = 100;
  maxHunger = 100;

  inventory: Inventory = { wood: 0, stone: 0, food: 0, raft: 0, spear: 0, axe: 0, pickaxe: 0 };

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
}

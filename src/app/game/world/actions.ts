import {
  AXE_WOOD_COST,
  CAMPFIRE_WOOD_COST,
  CHEST_WOOD_COST,
  PICKAXE_STONE_COST,
  PICKAXE_WOOD_COST,
  Player,
  RAFT_STONE_COST,
  RAFT_WOOD_COST,
  SPEAR_STONE_COST,
  SPEAR_WOOD_COST,
  WALL_WOOD_COST,
} from '../entities/player';
import { ResourceType } from './resource-node';
import { Structure } from './structure';
import { World } from './world';

export const INTERACT_RADIUS = 46;
const CAMPFIRE_MIN_SPACING = 70;
const MAX_CAMPFIRES = 6;
const PLACEMENT_DISTANCE = 40;
const WALL_RADIUS = 14;
const CHEST_RADIUS = 13;

export type RadialSlot = 'top-left' | 'top-right' | 'left' | 'right';
export type FacingVector = { x: number; y: number };

export interface RadialAction {
  id: string;
  label: string;
  icon: string;
  slot: RadialSlot;
  execute: () => string;
  /** Short recipe hint shown under the label, e.g. "4 wood" — omitted for free actions. */
  cost?: string;
  targetChest?: Structure;
}

interface ActionCandidate {
  id: string;
  label: string;
  icon: string;
  available: boolean;
  execute: () => string;
  cost?: string;
  targetChest?: Structure;
}

/** Collects every action valid at the player's current position, then assigns up to 4 to fixed radial slots. */
export function buildActionsForPlayer(world: World, player: Player, facing: FacingVector): RadialAction[] {
  const nearWater = world.hasWaterNear(player.x, player.y, INTERACT_RADIUS);
  const tree = world.findNearestNodeOfType(player.x, player.y, INTERACT_RADIUS, ResourceType.Tree);
  const rock = world.findNearestNodeOfType(player.x, player.y, INTERACT_RADIUS, ResourceType.Rock);
  const berries = world.findNearestNodeOfType(player.x, player.y, INTERACT_RADIUS, ResourceType.BerryBush);
  const hasNearbyCampfire = !!world.findNearestStructure(player.x, player.y, CAMPFIRE_MIN_SPACING, 'campfire');
  const nearbyChest = world.findNearestStructure(player.x, player.y, INTERACT_RADIUS, 'chest');

  const placeX = player.x + facing.x * PLACEMENT_DISTANCE;
  const placeY = player.y + facing.y * PLACEMENT_DISTANCE;
  const placementSpotFree =
    world.isWalkableWorld(placeX, placeY, WALL_RADIUS) && !world.hasAnyStructureNear(placeX, placeY, WALL_RADIUS);

  const candidates: ActionCandidate[] = [
    {
      id: 'drink',
      label: 'Drink',
      icon: '💧',
      available: nearWater && player.thirst < player.maxThirst,
      execute: () => {
        player.thirst = Math.min(player.maxThirst, player.thirst + 40);
        return 'Drank water (+40 thirst)';
      },
    },
    {
      id: 'chop',
      label: 'Chop',
      icon: '🪓',
      available: !!tree,
      execute: () => {
        if (!tree) return '';
        const yieldAmount = player.inventory.axe > 0 ? 2 : 1;
        tree.amount -= 1;
        player.inventory.wood += yieldAmount;
        if (tree.amount <= 0) world.removeNode(tree);
        return `+${yieldAmount} Wood`;
      },
    },
    {
      id: 'mine',
      label: 'Mine',
      icon: '⛏️',
      available: !!rock,
      execute: () => {
        if (!rock) return '';
        const yieldAmount = player.inventory.pickaxe > 0 ? 2 : 1;
        rock.amount -= 1;
        player.inventory.stone += yieldAmount;
        if (rock.amount <= 0) world.removeNode(rock);
        return `+${yieldAmount} Stone`;
      },
    },
    {
      id: 'forage',
      label: 'Forage',
      icon: '🫐',
      available: !!berries,
      execute: () => {
        if (!berries) return '';
        berries.amount -= 1;
        player.inventory.food += 1;
        if (berries.amount <= 0) world.removeNode(berries);
        return '+1 Food';
      },
    },
    {
      id: 'open-chest',
      label: 'Open Chest',
      icon: '📦',
      available: !!nearbyChest,
      execute: () => '',
      targetChest: nearbyChest,
    },
    {
      id: 'board-raft',
      label: 'Board Raft',
      icon: '🛶',
      available: nearWater && !player.onRaft && player.inventory.raft > 0,
      execute: () => {
        player.onRaft = true;
        return 'Boarded the raft';
      },
    },
    {
      id: 'build-raft',
      label: 'Build Raft',
      icon: '🪵',
      cost: `${RAFT_WOOD_COST} wood · ${RAFT_STONE_COST} stone`,
      available:
        nearWater &&
        player.inventory.raft === 0 &&
        player.inventory.wood >= RAFT_WOOD_COST &&
        player.inventory.stone >= RAFT_STONE_COST,
      execute: () => {
        player.inventory.wood -= RAFT_WOOD_COST;
        player.inventory.stone -= RAFT_STONE_COST;
        player.inventory.raft += 1;
        return 'Raft built!';
      },
    },
    {
      id: 'craft-axe',
      label: 'Craft Axe',
      icon: '🪓',
      cost: `${AXE_WOOD_COST} wood`,
      available: player.inventory.axe === 0 && player.inventory.wood >= AXE_WOOD_COST,
      execute: () => {
        player.inventory.wood -= AXE_WOOD_COST;
        player.inventory.axe += 1;
        return 'Axe crafted!';
      },
    },
    {
      id: 'craft-pickaxe',
      label: 'Craft Pickaxe',
      icon: '⛏️',
      cost: `${PICKAXE_WOOD_COST} wood · ${PICKAXE_STONE_COST} stone`,
      available:
        player.inventory.pickaxe === 0 &&
        player.inventory.wood >= PICKAXE_WOOD_COST &&
        player.inventory.stone >= PICKAXE_STONE_COST,
      execute: () => {
        player.inventory.wood -= PICKAXE_WOOD_COST;
        player.inventory.stone -= PICKAXE_STONE_COST;
        player.inventory.pickaxe += 1;
        return 'Pickaxe crafted!';
      },
    },
    {
      id: 'craft-spear',
      label: 'Craft Spear',
      icon: '🗡️',
      cost: `${SPEAR_WOOD_COST} wood · ${SPEAR_STONE_COST} stone`,
      available: player.inventory.spear === 0 && player.inventory.wood >= SPEAR_WOOD_COST && player.inventory.stone >= SPEAR_STONE_COST,
      execute: () => {
        player.inventory.wood -= SPEAR_WOOD_COST;
        player.inventory.stone -= SPEAR_STONE_COST;
        player.inventory.spear += 1;
        return 'Spear crafted!';
      },
    },
    {
      id: 'build-campfire',
      label: 'Build Fire',
      icon: '🔥',
      cost: `${CAMPFIRE_WOOD_COST} wood`,
      available: !hasNearbyCampfire && world.structures.length < MAX_CAMPFIRES && player.inventory.wood >= CAMPFIRE_WOOD_COST,
      execute: () => {
        player.inventory.wood -= CAMPFIRE_WOOD_COST;
        world.addStructure('campfire', player.x, player.y, 70);
        return 'Campfire built!';
      },
    },
    {
      id: 'build-wall',
      label: 'Build Wall',
      icon: '🧱',
      cost: `${WALL_WOOD_COST} wood`,
      available: placementSpotFree && player.inventory.wood >= WALL_WOOD_COST,
      execute: () => {
        player.inventory.wood -= WALL_WOOD_COST;
        world.addStructure('wall', placeX, placeY, WALL_RADIUS);
        return 'Wall built!';
      },
    },
    {
      id: 'build-chest',
      label: 'Build Chest',
      icon: '📦',
      cost: `${CHEST_WOOD_COST} wood`,
      available: placementSpotFree && player.inventory.wood >= CHEST_WOOD_COST,
      execute: () => {
        player.inventory.wood -= CHEST_WOOD_COST;
        world.addStructure('chest', placeX, placeY, CHEST_RADIUS);
        return 'Chest built!';
      },
    },
  ];

  const slots: RadialSlot[] = ['top-left', 'top-right', 'left', 'right'];
  const actions: RadialAction[] = [];
  for (const candidate of candidates) {
    if (!candidate.available) continue;
    if (actions.length >= slots.length) break;
    actions.push({
      id: candidate.id,
      label: candidate.label,
      icon: candidate.icon,
      slot: slots[actions.length],
      execute: candidate.execute,
      cost: candidate.cost,
      targetChest: candidate.targetChest,
    });
  }
  return actions;
}

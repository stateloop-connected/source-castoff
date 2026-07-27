import { Inventory } from './entities/player';
import { ChestStorage, StructureType } from './world/structure';

const SAVE_KEY = 'castoff-save-v1';

export interface SaveData {
  version: 1;
  player: {
    x: number;
    y: number;
    health: number;
    thirst: number;
    hunger: number;
    onRaft: boolean;
    inventory: Inventory;
  };
  /** Only nodes that have been partially chopped/mined/foraged — full nodes are recreated by deterministic world gen. */
  nodeOverrides: Array<{ id: number; amount: number }>;
  /** Nodes fully depleted and removed — these no longer exist to report their own amount, so track ids separately. */
  removedNodeIds: number[];
  structures: Array<{ type: StructureType; x: number; y: number; radius: number; storage?: ChestStorage }>;
  timeOfDay: number;
}

export function saveGame(data: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // Storage unavailable (private browsing, quota) — silently skip, nothing the player can act on.
  }
}

export function loadGame(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SaveData;
    if (parsed.version !== 1) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // ignore
  }
}

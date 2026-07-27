export type EnemyKind = 'crab' | 'wolf';
export type EnemyState = 'wander' | 'chase' | 'attack';

export class Enemy {
  state: EnemyState = 'wander';
  facing = { x: 0, y: 1 };
  health: number;

  wanderTarget: { x: number; y: number } | null = null;
  wanderPauseTimer = 0;
  attackCooldownTimer = 0;
  hitFlashTimer = 0;

  constructor(
    public readonly id: number,
    public readonly kind: EnemyKind,
    public x: number,
    public y: number,
    public readonly radius: number,
    public readonly maxHealth: number,
  ) {
    this.health = maxHealth;
  }
}

import { clamp } from './util';

/** Top-left world-space corner of the viewport; follows a target and clamps to world bounds. */
export class Camera {
  x = 0;
  y = 0;

  constructor(
    public viewWidth: number,
    public viewHeight: number,
  ) {}

  follow(targetX: number, targetY: number, worldWidth: number, worldHeight: number): void {
    const maxX = Math.max(0, worldWidth - this.viewWidth);
    const maxY = Math.max(0, worldHeight - this.viewHeight);
    this.x = clamp(targetX - this.viewWidth / 2, 0, maxX);
    this.y = clamp(targetY - this.viewHeight / 2, 0, maxY);
  }

  worldToScreen(x: number, y: number): { x: number; y: number } {
    return { x: x - this.x, y: y - this.y };
  }
}

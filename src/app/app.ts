import { Component } from '@angular/core';
import { GameCanvasComponent } from './game/game-canvas/game-canvas.component';
import { HudOverlayComponent } from './game/hud/hud-overlay/hud-overlay.component';

@Component({
  selector: 'app-root',
  imports: [GameCanvasComponent, HudOverlayComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {}

import { Component } from '@angular/core';
import { GameEngineService } from '../../game-engine.service';
import { StatsBarComponent } from '../stats-bar/stats-bar.component';
import { HotbarComponent } from '../hotbar/hotbar.component';
import { RadialMenuComponent } from '../radial-menu/radial-menu.component';
import { ChestPanelComponent } from '../chest-panel/chest-panel.component';
import { MinimapComponent } from '../minimap/minimap.component';

@Component({
  selector: 'app-hud-overlay',
  imports: [StatsBarComponent, HotbarComponent, RadialMenuComponent, ChestPanelComponent, MinimapComponent],
  templateUrl: './hud-overlay.component.html',
  styleUrl: './hud-overlay.component.scss',
})
export class HudOverlayComponent {
  constructor(public readonly engine: GameEngineService) {}

  restart(): void {
    this.engine.restart();
  }
}

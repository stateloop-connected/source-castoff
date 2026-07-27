import { Component } from '@angular/core';
import { GameEngineService } from '../../game-engine.service';

@Component({
  selector: 'app-stats-bar',
  templateUrl: './stats-bar.component.html',
  styleUrl: './stats-bar.component.scss',
})
export class StatsBarComponent {
  constructor(public readonly engine: GameEngineService) {}

  percent(value: number, max: number): number {
    return max > 0 ? (value / max) * 100 : 0;
  }

  round(value: number): number {
    return Math.round(value);
  }
}

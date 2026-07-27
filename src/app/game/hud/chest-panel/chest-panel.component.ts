import { Component } from '@angular/core';
import { GameEngineService } from '../../game-engine.service';

type Resource = 'wood' | 'stone' | 'food';
const TRANSFER_AMOUNT = 5;

@Component({
  selector: 'app-chest-panel',
  templateUrl: './chest-panel.component.html',
  styleUrl: './chest-panel.component.scss',
})
export class ChestPanelComponent {
  constructor(public readonly engine: GameEngineService) {}

  take(resource: Resource): void {
    this.engine.withdrawFromChest(resource, TRANSFER_AMOUNT);
  }

  store(resource: Resource): void {
    this.engine.depositToChest(resource, TRANSFER_AMOUNT);
  }

  close(): void {
    this.engine.closeChest();
  }
}

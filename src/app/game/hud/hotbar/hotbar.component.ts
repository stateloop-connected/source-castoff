import { Component } from '@angular/core';
import { GameEngineService } from '../../game-engine.service';

@Component({
  selector: 'app-hotbar',
  templateUrl: './hotbar.component.html',
  styleUrl: './hotbar.component.scss',
})
export class HotbarComponent {
  constructor(public readonly engine: GameEngineService) {}

  eat(): void {
    this.engine.eatFood();
  }

  hasTools(): boolean {
    const inv = this.engine.inventory();
    return inv.axe > 0 || inv.pickaxe > 0 || inv.spear > 0 || inv.raft > 0;
  }
}

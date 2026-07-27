import { Component } from '@angular/core';
import { GameEngineService } from '../../game-engine.service';
import { RadialAction, RadialSlot } from '../../world/actions';

@Component({
  selector: 'app-radial-menu',
  templateUrl: './radial-menu.component.html',
  styleUrl: './radial-menu.component.scss',
})
export class RadialMenuComponent {
  constructor(public readonly engine: GameEngineService) {}

  bySlot(slot: RadialSlot): RadialAction | undefined {
    return this.engine.menuActions().find((a) => a.slot === slot);
  }

  select(action: RadialAction | undefined): void {
    if (action) this.engine.selectAction(action);
  }

  cancel(): void {
    this.engine.cancelMenu();
  }
}

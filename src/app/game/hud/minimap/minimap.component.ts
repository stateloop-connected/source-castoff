import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild } from '@angular/core';
import { GameEngineService } from '../../game-engine.service';

@Component({
  selector: 'app-minimap',
  templateUrl: './minimap.component.html',
  styleUrl: './minimap.component.scss',
})
export class MinimapComponent implements AfterViewInit, OnDestroy {
  @ViewChild('minimap') private canvasRef!: ElementRef<HTMLCanvasElement>;

  constructor(public readonly engine: GameEngineService) {}

  ngAfterViewInit(): void {
    this.engine.attachMinimap(this.canvasRef.nativeElement);
  }

  ngOnDestroy(): void {
    this.engine.detachMinimap();
  }
}

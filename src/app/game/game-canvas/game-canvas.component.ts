import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild } from '@angular/core';
import { GameEngineService } from '../game-engine.service';

@Component({
  selector: 'app-game-canvas',
  templateUrl: './game-canvas.component.html',
  styleUrl: './game-canvas.component.scss',
})
export class GameCanvasComponent implements AfterViewInit, OnDestroy {
  @ViewChild('canvas') private canvasRef!: ElementRef<HTMLCanvasElement>;

  constructor(private readonly engine: GameEngineService) {}

  ngAfterViewInit(): void {
    this.engine.init(this.canvasRef.nativeElement);
    this.engine.start();
  }

  ngOnDestroy(): void {
    this.engine.dispose();
  }
}

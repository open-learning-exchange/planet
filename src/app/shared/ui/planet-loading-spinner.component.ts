import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { MatProgressSpinner } from '@angular/material/progress-spinner';

@Component({
  selector: 'planet-loading-spinner',
  template: `
    <div class="planet-spinner-container">
      <mat-spinner diameter="40"></mat-spinner>
      <div class="planet-spinner-text">{{ text }}</div>
    </div>
  `,
  styles: [`
    :host {
      align-items: center;
      display: flex;
      justify-content: center;

      .planet-spinner-container {
        align-items: center;
        display: flex;
        flex-direction: column;
        gap: 16px;
        padding: 24px;
      }
    }
  `],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatProgressSpinner]
})
export class PlanetLoadingSpinnerComponent {
  @Input() text = $localize `Loading`;
}

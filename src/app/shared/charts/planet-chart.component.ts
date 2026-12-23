import { Component, ElementRef, EventEmitter, Input, NgZone, OnChanges, OnDestroy, Output, ViewChild } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import type { Chart, ChartConfiguration, ChartDataset, ChartOptions } from 'chart.js';

import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { formatDate, styleVariables } from '@shared/utils';
import { loadChart, PlanetChartType, RegisterableKey, registerablesByType, wrapText } from './chart.utils';
import { valueLabelsPlugin } from './chart-value-labels';

const titleFont = 'bold 14px sans-serif';
const titleLineHeight = 18;

@Component({
  selector: 'planet-chart',
  templateUrl: './planet-chart.component.html',
  styleUrls: [ './planet-chart.component.scss' ],
  imports: [ MatIconButton, MatIcon, MatTooltip, PlanetLoadingSpinnerComponent ]
})
export class PlanetChartComponent implements OnChanges, OnDestroy {

  @Input() chartId: string;
  @Input() ariaLabel: string;
  @Input() type: PlanetChartType = 'bar';
  @Input() labels: (string | string[])[] = [];
  @Input() datasets: ChartDataset[] = [];
  @Input() options: ChartOptions = {};
  @Input() height: number;
  @Input() exportTitle: string;
  @Input() clickable = false;
  @Output() elementClick = new EventEmitter<{ index: number, x: number, y: number }>();
  @ViewChild('canvas') set canvas(canvas: ElementRef<HTMLCanvasElement> | undefined) {
    this.canvasElement = canvas?.nativeElement;
    this.renderChart();
  }
  chart: Chart;
  // The Clipboard API only exists in secure contexts, and community servers on Pis serve plain HTTP
  canCopy = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;
  private canvasElement: HTMLCanvasElement;

  constructor(
    private ngZone: NgZone,
    private planetMessageService: PlanetMessageService
  ) {}

  get hasData() {
    return this.datasets.some(dataset => (dataset.data as number[]).some(value => !!value));
  }

  ngOnChanges() {
    if (this.canvasElement) {
      this.renderChart();
    }
  }

  ngOnDestroy() {
    this.canvasElement = undefined;
    this.destroyChart();
  }

  downloadChart() {
    const link = document.createElement('a');
    link.download = `${this.chartId}-${formatDate(new Date())}.png`;
    link.href = this.canvasWithBackground().toDataURL('image/png');
    link.click();
  }

  async copyChart() {
    // Safari only allows the write if the item is built during the click, so the blob goes in as a promise
    const blob = new Promise<Blob>(resolve => this.canvasWithBackground().toBlob(resolve, 'image/png'));
    try {
      await navigator.clipboard.write([ new ClipboardItem({ 'image/png': blob }) ]);
      this.planetMessageService.showMessage($localize`Chart copied to clipboard`);
    } catch {
      this.planetMessageService.showAlert($localize`Failed to copy chart to clipboard`);
    }
  }

  private async renderChart() {
    const canvas = this.canvasElement;
    if (!canvas) {
      this.destroyChart();
      return;
    }
    const types = new Set([ this.type, ...this.datasets.map(dataset => dataset.type as PlanetChartType).filter(type => type) ]);
    const plugins: RegisterableKey[] = [ 'Legend', 'Tooltip', 'Title', 'SubTitle' ];
    const chartJs = await loadChart([ ...plugins, ...[ ...types ].flatMap(type => registerablesByType[type]) ])
      .catch(error => {
        console.error(error);
        this.planetMessageService.showReload();
      });
    // The canvas can be replaced while Chart.js loads, and the render for the new one draws it
    if (!chartJs || canvas !== this.canvasElement) {
      return;
    }
    const { Chart: ChartJs } = chartJs;
    const data = { labels: this.labels, datasets: this.datasets };
    if (this.chart?.canvas === canvas && (this.chart.config as ChartConfiguration).type === this.type) {
      this.chart.data = data;
      this.chart.options = this.chartOptions();
      this.chart.update('none');
      return;
    }
    this.destroyChart();
    this.ngZone.runOutsideAngular(() => {
      const config = { type: this.type, data, options: this.chartOptions(), plugins: [ valueLabelsPlugin ] };
      this.chart = new ChartJs(canvas, config as ChartConfiguration);
    });
  }

  private destroyChart() {
    this.chart?.destroy();
    this.chart = undefined;
  }

  private chartOptions(): ChartOptions {
    const { plugins, ...options } = this.options;
    return {
      responsive: true,
      maintainAspectRatio: false,
      // Animation and full-resolution backing stores cost the most on low-end tablets
      animation: false,
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      ...options,
      ...(this.clickable ? this.clickOptions() : {}),
      plugins: { legend: { position: 'bottom' }, ...plugins }
    };
  }

  private clickOptions(): ChartOptions {
    return {
      onHover: ({ native }, elements) => {
        (native.target as HTMLElement).style.cursor = elements.length ? 'pointer' : '';
      },
      onClick: ({ native }, [ element ]) => {
        if (element) {
          const { clientX, clientY } = native as MouseEvent;
          this.ngZone.run(() => this.elementClick.emit({ index: element.index, x: clientX, y: clientY }));
        }
      }
    };
  }

  private canvasWithBackground() {
    const ratio = this.chart.currentDevicePixelRatio;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    context.font = titleFont;
    const fits = (line: string) => context.measureText(line).width <= this.chart.width - 16;
    const lines = this.exportTitle ? wrapText(this.exportTitle, fits) : [];
    const bandHeight = lines.length ? lines.length * titleLineHeight + 16 : 0;
    canvas.width = this.chart.canvas.width;
    canvas.height = this.chart.canvas.height + bandHeight * ratio;
    context.fillStyle = styleVariables.white;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(this.chart.canvas, 0, bandHeight * ratio);
    context.scale(ratio, ratio);
    context.fillStyle = 'black';
    context.font = titleFont;
    context.textAlign = 'center';
    context.textBaseline = 'top';
    lines.forEach((line, index) => context.fillText(line, this.chart.width / 2, 12 + index * titleLineHeight));
    return canvas;
  }

}

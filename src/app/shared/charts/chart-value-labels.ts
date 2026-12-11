import type { Chart, ChartDataset, Plugin } from 'chart.js';

// One label per bar; '\n' starts a second line
export type LabelledDataset = ChartDataset & { valueLabels?: string[] };

const lineHeight = 14;

export const valueLabelsPlugin: Plugin = {
  id: 'valueLabels',
  afterDatasetsDraw: (chart: Chart) => {
    const { ctx } = chart;
    ctx.save();
    ctx.font = '12px sans-serif';
    ctx.fillStyle = 'black';
    chart.data.datasets.forEach((dataset: LabelledDataset, datasetIndex) => {
      if (!dataset.valueLabels || !chart.isDatasetVisible(datasetIndex)) {
        return;
      }
      chart.getDatasetMeta(datasetIndex).data.forEach((bar, index) => {
        const lines = dataset.valueLabels[index]?.split('\n') ?? [];
        if (!lines[0]) {
          return;
        }
        if (chart.options.indexAxis === 'y') {
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(lines.join(' '), bar.x + 4, bar.y);
        } else {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          lines.forEach((line, lineIndex) => ctx.fillText(line, bar.x, bar.y - 4 - (lines.length - 1 - lineIndex) * lineHeight));
        }
      });
    });
    ctx.restore();
  }
};

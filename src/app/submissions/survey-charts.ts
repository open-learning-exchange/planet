import type { ChartOptions } from 'chart.js';

import { LabelledDataset } from '@shared/charts/chart-value-labels';
import { PlanetChartType, chartColors } from '@shared/charts/chart.utils';
import { styleVariables } from '@shared/utils';

import { ChoiceAggregate, RatingAggregate, percent } from './survey-aggregates';

export interface SurveyChart {
  type: PlanetChartType;
  labels: string[];
  datasets: LabelledDataset[];
  options: ChartOptions;
  summary: string;
}

const ratingColor = styleVariables.chartPalette[0];

const summaryLines = (mean: string | null, answeredBy: string, gapBelow: number): ChartOptions['plugins'] => ({
  title: { display: mean !== null, text: mean ?? '', font: { size: 15, weight: 'bold' }, color: 'black' },
  subtitle: { display: true, text: answeredBy, padding: { bottom: gapBelow } }
});

const barScales = (isRatingScale: boolean, isPercent: boolean): ChartOptions['scales'] => ({
  x: { title: { display: true, text: isRatingScale ? $localize`Rating` : $localize`Choice` } },
  y: {
    beginAtZero: true,
    max: isPercent ? 100 : undefined,
    ticks: { precision: 0 },
    title: { display: true, text: isPercent ? $localize`% of responses` : $localize`Number of responses` }
  }
});

export const questionChart = (aggregate: ChoiceAggregate | RatingAggregate, respondents: number): SurveyChart => {
  const isBar = aggregate.type !== 'select';
  const isRatingScale = aggregate.type === 'ratingScale';
  const isPercent = aggregate.type === 'selectMultiple';
  const share = (count: number) => `${percent(count, aggregate.answered)}%`;
  const mean = aggregate.type === 'ratingScale' && aggregate.mean !== null ?
    $localize`Mean ${aggregate.mean} out of ${aggregate.counts.length}` : null;
  const answeredBy = $localize`Answered by ${aggregate.answered} of ${respondents}`;
  return {
    type: isBar ? 'bar' : 'doughnut',
    // Small slices have no room for numbers, so a doughnut's go in its legend
    labels: aggregate.counts.map(({ label, count }) => isBar ? label : `${label}: ${count} (${share(count)})`),
    datasets: [ {
      data: aggregate.counts.map(({ count }) => isPercent ? percent(count, aggregate.answered) : count),
      backgroundColor: isRatingScale ? ratingColor : chartColors(aggregate.counts.length),
      valueLabels: isBar ? aggregate.counts.map(({ count }) => count ? `${count}\n${share(count)}` : '') : undefined
    } ],
    summary: [ mean, answeredBy ].filter(Boolean).join(' · '),
    options: isBar ?
      // Bars need room above them for their two-line labels
      { plugins: { legend: { display: false }, ...summaryLines(mean, answeredBy, 36) }, scales: barScales(isRatingScale, isPercent) } :
      {
        plugins: {
          legend: { position: 'bottom' },
          tooltip: { callbacks: { label: ({ label }) => label } },
          ...summaryLines(mean, answeredBy, 8)
        }
      }
  };
};

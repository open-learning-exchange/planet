import type { ChartOptions } from 'chart.js';

import { LabelledDataset } from '@shared/charts/chart-value-labels';
import { PlanetChartType, chartColors } from '@shared/charts/chart.utils';
import { styleVariables, truncateText } from '@shared/utils';

import { ChoiceAggregate, RatingAggregate, chartLabels, percent } from './survey-aggregates';

export interface SurveyChart {
  type: PlanetChartType;
  labels: (string | string[])[];
  datasets: LabelledDataset[];
  options: ChartOptions;
  summary: string;
}

const ratingColor = styleVariables.chartPalette[0];

const summaryLines = (mean: string | null, answeredBy: string, gapBelow: number): ChartOptions['plugins'] => ({
  title: { display: mean !== null, text: mean ?? '', font: { size: 15, weight: 'bold' }, color: 'black' },
  subtitle: { display: true, text: answeredBy, padding: { bottom: gapBelow } }
});

const barScales = (isRatingScale: boolean, isPercent: boolean, hasPointLabels: boolean): ChartOptions['scales'] => ({
  x: {
    title: { display: true, text: isRatingScale ? $localize`Rating` : $localize`Choice` },
    ticks: hasPointLabels ? { autoSkip: false } : {}
  },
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
  const withShare = ({ label, count }: { label: string, count: number }) => `${label}: ${count} (${share(count)})`;
  const mean = aggregate.type === 'ratingScale' && aggregate.mean !== null ?
    $localize`Mean ${aggregate.mean} out of ${aggregate.counts.length}` : null;
  const answeredBy = $localize`Answered by ${aggregate.answered} of ${respondents}`;
  const labels = isBar ? chartLabels(aggregate) :
    aggregate.counts.map(({ label, count }) => withShare({ label: truncateText(label, 40), count }));
  return {
    type: isBar ? 'bar' : 'doughnut',
    labels,
    datasets: [ {
      data: aggregate.counts.map(({ count }) => isPercent ? percent(count, aggregate.answered) : count),
      backgroundColor: isRatingScale ? ratingColor : chartColors(aggregate.counts.length),
      valueLabels: isBar ? aggregate.counts.map(({ count }) => count ? `${count}\n${share(count)}` : '') : undefined
    } ],
    summary: [ mean, answeredBy ].filter(Boolean).join(' · '),
    options: isBar ?
      {
        plugins: { legend: { display: false }, ...summaryLines(mean, answeredBy, 36) },
        scales: barScales(isRatingScale, isPercent, labels.some(Array.isArray))
      } :
      {
        plugins: {
          legend: { position: 'bottom' },
          tooltip: { callbacks: { label: ({ dataIndex }) => withShare(aggregate.counts[dataIndex]) } },
          ...summaryLines(mean, answeredBy, 8)
        }
      }
  };
};

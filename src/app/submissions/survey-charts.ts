import type { ChartOptions } from 'chart.js';

import { LabelledDataset } from '@shared/charts/chart-value-labels';
import { PlanetChartType, chartColors } from '@shared/charts/chart.utils';
import { styleVariables, truncateText } from '@shared/utils';

import {
  ChoiceAggregate, QuestionAggregate, RatingAggregate, aggregateSurvey, chartLabels, isChartable, percent, wrapWords
} from './survey-aggregates';
import { SurveyComparison, surveyGroups } from './survey-comparison';
import { minGroupSize } from './survey-group-findings';

export interface SurveyChart {
  type: PlanetChartType;
  labels: (string | string[])[];
  datasets: LabelledDataset[];
  options: ChartOptions;
  summary: string;
  height?: number;
  fullLabels?: string[];
}

interface GroupAggregate {
  label: string;
  aggregate: QuestionAggregate;
}

const ratingColor = styleVariables.chartPalette[0];
const groupBarHeight = 15;
const labelLineHeight = 15;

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

const groupLabel = (name: string, aggregate: QuestionAggregate) => {
  const { answered } = aggregate;
  const size = answered < minGroupSize ?
    $localize`${name}:group: (${answered}:count:, indicative)` : `${name} (${answered})`;
  return aggregate.type === 'ratingScale' && aggregate.mean !== null ? `${size} · ${$localize`mean ${aggregate.mean}`}` : size;
};

const comparisonChart = (
  aggregate: ChoiceAggregate | RatingAggregate, groups: GroupAggregate[], comparedBy: string, respondents: number
): SurveyChart => {
  const fullLabels = chartLabels(aggregate).map(label => [].concat(label).join(' '));
  const labels = fullLabels.map(label => wrapWords(truncateText(label, 60)));
  const answered = groups.reduce((total, group) => total + group.aggregate.answered, 0);
  const summary = [ $localize`Compared by ${truncateText(comparedBy, 45)}`, $localize`Answered by ${answered} of ${respondents}` ];
  const longestLabel = Math.max(...labels.map(lines => lines.length));
  const rowHeight = Math.max(groups.length * groupBarHeight, longestLabel * labelLineHeight) + 12;
  return {
    type: 'bar',
    labels,
    fullLabels,
    datasets: groups.map((group, index) => {
      const share = (count: number) => percent(count, group.aggregate.answered);
      return {
        label: groupLabel(truncateText(group.label, 30), group.aggregate),
        fullLabel: groupLabel(group.label, group.aggregate),
        data: group.aggregate.counts.map(({ count }) => share(count)),
        backgroundColor: styleVariables.chartPalette[index],
        valueLabels: group.aggregate.counts.map(({ count }) => count ? `${share(count)}% (${count})` : '')
      };
    }),
    summary: summary.join(' · '),
    height: labels.length * rowHeight + groups.length * 20 + 120,
    options: {
      indexAxis: 'y',
      layout: { padding: { right: 80 } },
      plugins: {
        subtitle: { display: true, text: summary, padding: { bottom: 8 } },
        tooltip: { callbacks: {
          title: ([ { dataIndex } ]) => wrapWords(fullLabels[dataIndex], 40),
          label: ({ dataset, dataIndex }) => {
            const { fullLabel, valueLabels } = dataset as LabelledDataset;
            return wrapWords(`${fullLabel}: ${valueLabels[dataIndex] || '0%'}`, 40);
          }
        } }
      },
      scales: {
        x: { beginAtZero: true, max: 100, title: { display: true, text: $localize`% of each group's answers` } },
        y: { ticks: { autoSkip: false } }
      }
    }
  };
};

export const surveyCharts = (questions: any[], submissions: any[], comparison: SurveyComparison | null) => {
  const aggregates = aggregateSurvey(questions, submissions).questions.filter(isChartable);
  if (!comparison) {
    return { notes: [], charts: aggregates.map(aggregate => ({ aggregate, chart: questionChart(aggregate, submissions.length) })) };
  }
  const { groups, notes } = surveyGroups(submissions, comparison);
  const grouped = groups.map(group => ({ label: group.label, questions: aggregateSurvey(questions, group.submissions).questions }));
  const respondents = groups.reduce((total, group) => total + group.submissions.length, 0);
  return {
    notes,
    charts: aggregates.map(aggregate => ({
      aggregate,
      chart: aggregate.index === comparison.question ?
        questionChart(aggregate, submissions.length) :
        comparisonChart(
          aggregate, grouped.map(group => ({ label: group.label, aggregate: group.questions[aggregate.index] })),
          comparison.label, respondents
        )
    }))
  };
};

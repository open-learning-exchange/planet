import { formatDate, formatNumber } from '@angular/common';

import { styleVariables, truncateText } from '@shared/utils';

import { SurveyOverview } from './survey-overview';

const answersPerRow = 4;
const maxAnswerLength = 60;
const noteStyle = { fontSize: 8, color: '#555555' };

const bar = (percent: number, width: number, height: number) => ({
  canvas: [
    { type: 'rect', x: 0, y: 0, w: width, h: height, color: '#eeeeee' },
    ...(percent > 0 ? [ { type: 'rect', x: 0, y: 0, w: width * percent / 100, h: height, color: styleVariables.primary } ] : [])
  ]
});

const wrapped = (text: string) => ({ text, wordBreak: /\S{18}/.test(text) ? 'break-all' : 'normal' });

const answeredBy = (answered: number, responses: number) =>
  answered < responses ? [ { text: $localize`Answered by ${answered} of ${responses}`, ...noteStyle } ] : [];

const section = (title: string, note: string, widths: (string | number)[], rows: any[][]) => ({
  table: {
    headerRows: 1,
    keepWithHeaderRows: 1,
    dontBreakRows: true,
    widths,
    body: [
      [
        { text: [ { text: title, fontSize: 13, bold: true }, { text: `  ${note}`, ...noteStyle } ], colSpan: widths.length },
        ...widths.slice(1).map(() => '')
      ],
      ...rows
    ]
  },
  layout: 'noBorders',
  fontSize: 8,
  margin: [ 0, 10, 0, 0 ]
});

const totals = (overview: SurveyOverview, localeId: string) => {
  const date = (time: number) => formatDate(time, 'mediumDate', localeId);
  const total = (label: string, value: string, notes: string[] = []) => ({
    stack: [ { text: label, ...noteStyle }, { text: value, fontSize: 11 }, ...notes.map(text => ({ text, ...noteStyle })) ]
  });
  return {
    columns: [
      total($localize`First and last submitted`, `${date(overview.firstSubmitted)}\n${date(overview.lastSubmitted)}`),
      total($localize`Unique submitters`, `${overview.submitters}`,
        overview.withoutAccount ? [ $localize`Responses without an account: ${overview.withoutAccount}` ] : []),
      ...(overview.teams ? [ total($localize`Teams`, `${overview.teams}`,
        overview.withoutTeam ? [ $localize`Responses without a team: ${overview.withoutTeam}` ] : []) ] : []),
      total($localize`Submitted from`, overview.sources.map(({ label, count }) => `${label}: ${count}`).join('\n'))
    ],
    columnGap: 12,
    margin: [ 0, 15, 0, 5 ]
  };
};

export const overviewPdfContent = (overview: SurveyOverview, localeId: string): any[] => {
  const { responses, ratingScales, topAnswers } = overview;
  const cards = topAnswers.map(({ title, answered, answers }) => ({
    stack: [
      { ...wrapped(title), bold: true },
      ...answeredBy(answered, responses),
      ...answers.flatMap(({ label, count, percent }) => [
        {
          columns: [
            wrapped(truncateText(label, maxAnswerLength)),
            { text: `${count} (${formatNumber(percent, localeId)}%)`, width: 'auto', noWrap: true }
          ],
          columnGap: 4,
          margin: [ 0, 2, 0, 0 ]
        },
        bar(percent, 118, 2)
      ])
    ],
    margin: [ 0, 0, 0, 4 ]
  }));
  const cardRows = cards.flatMap((_, index) => index % answersPerRow ? [] : [
    Array.from({ length: answersPerRow }, (_slot, column) => cards[index + column] ?? '')
  ]);
  return [
    totals(overview, localeId),
    ...ratingScales.map(({ scaleMax, ratings }) => section(
      $localize`Rated 1 to ${scaleMax}`, $localize`Mean rating, lowest first`, [ '*', 130, 25 ],
      ratings.map(({ label, answered, mean, width }) => [
        { stack: [ label, ...answeredBy(answered, responses) ] },
        { ...bar(width, 130, 4), margin: [ 0, 3, 0, 0 ] },
        { text: formatNumber(mean, localeId, '1.2-2'), alignment: 'right' }
      ])
    )),
    ...(cardRows.length ? [ section($localize`Top Answers`, '', Array(answersPerRow).fill('*'), cardRows) ] : [])
  ];
};

import { TestBed } from '@angular/core/testing';

import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';
import { styleVariables } from '@shared/utils';

import { SubmissionsResultsComponent } from './submissions-results.component';

describe('SubmissionsResultsComponent', () => {
  const survey = {
    questions: [
      { type: 'input', body: 'Name?' },
      { type: 'select', body: '## Section 1\n### 2. Pick one', choices: [ { id: 'a', text: 'Yes' }, { id: 'b', text: 'No' } ] },
      { type: 'selectMultiple', body: 'Pick any', choices: [ { id: 'c', text: 'Red' }, { id: 'd', text: 'Blue' } ] },
      { type: 'ratingScale', body: 'Rate water', scaleMax: 3 },
      { type: 'ratingScale', body: 'Rate roads', scaleMax: 3, scaleLabels: [ 'Poor', '', 'Good' ] }
    ]
  };
  const submission = (userId: string, values: any[]) => ({ user: { _id: userId }, answers: values.map(value => ({ value })) });
  // Planet stores a picked choice as an object, myPlanet as its text
  const submissions = [
    submission('user-1', [ 'Ann', { id: 'a', text: 'Yes' }, [ { id: 'c', text: 'Red' }, { id: 'd', text: 'Blue' } ], '3', '1' ]),
    submission('user-2', [ 'Bo', 'Yes', [ { id: 'd', text: 'Blue' } ], '2', '2' ]),
    submission('user-3', [ 'Cy', { id: 'b', text: 'No' }, [], '3', '1' ])
  ];
  const results = () => {
    const component = new SubmissionsResultsComponent(undefined, TestBed.inject(MarkdownRenderService));
    component.survey = survey;
    component.submissions = submissions;
    component.ngOnChanges();
    return component;
  };

  it('charts each choice and rating scale question with its counts, percentages and title', () => {
    const [ select, selectMultiple, ratingScale, labelledScale ] = results().questionCharts;

    expect(results().questionCharts.map(chart => chart.index)).toEqual([ 1, 2, 3, 4 ]);
    expect(select).toMatchObject({
      type: 'doughnut', title: '2: Pick one', labels: [ 'Yes: 2 (66.7%)', 'No: 1 (33.3%)' ], datasets: [ { data: [ 2, 1 ] } ]
    });
    expect(select.datasets[0].backgroundColor).toEqual(styleVariables.chartPalette.slice(0, 2));
    expect(selectMultiple).toMatchObject({
      type: 'bar', labels: [ 'Red', 'Blue' ], datasets: [ { data: [ 50, 100 ], valueLabels: [ '1\n50%', '2\n100%' ] } ], isMultiSelect: true
    });
    expect(selectMultiple.options.plugins).toMatchObject({ title: { display: false }, subtitle: { text: 'Answered by 2 of 3' } });
    expect(ratingScale).toMatchObject({
      type: 'bar', labels: [ '1', '2', '3' ], datasets: [ { data: [ 0, 1, 2 ], valueLabels: [ '', '1\n33.3%', '2\n66.7%' ] } ]
    });
    expect(ratingScale.datasets[0].backgroundColor).toBe(styleVariables.chartPalette[0]);
    expect(ratingScale.options.plugins).toMatchObject({ title: { text: 'Mean 2.67 out of 3' }, subtitle: { text: 'Answered by 3 of 3' } });
    expect(ratingScale.summary).toBe('Mean 2.67 out of 3 · Answered by 3 of 3');
    expect(labelledScale).toMatchObject({
      labels: [ [ '1', 'Poor' ], '2', [ '3', 'Good' ] ], options: { scales: { x: { ticks: { autoSkip: false } } } }
    });
    expect(select.picks.map(pick => [ pick.choiceId, pick.count ])).toEqual([ [ 'a', 2 ], [ 'b', 1 ] ]);
    expect(ratingScale.picks.map(pick => [ pick.choiceId, pick.label, pick.count ]))
      .toEqual([ [ '1', '1', 0 ], [ '2', '2', 1 ], [ '3', '3', 2 ] ]);
    expect(labelledScale.picks.map(pick => [ pick.choiceId, pick.label ])).toEqual([ [ '1', '1 Poor' ], [ '2', '2' ], [ '3', '3 Good' ] ]);
    expect(results().textQuestions).toBe(1);
  });

});

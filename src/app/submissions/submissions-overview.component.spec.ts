import { TestBed } from '@angular/core/testing';

import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';

import { SubmissionsOverviewComponent } from './submissions-overview.component';

describe('SubmissionsOverviewComponent', () => {
  const overview = (questions: any[], submissions: any[]) => {
    const component = new SubmissionsOverviewComponent(TestBed.inject(MarkdownRenderService));
    component.survey = { questions };
    component.submissions = submissions;
    component.ngOnChanges();
    return component;
  };
  const response = (fields: object, ...values: any[]) => (
    { user: {}, source: 'planet-1', lastUpdateTime: 1, answers: values.map(value => ({ value })), ...fields }
  );

  it('counts submitters by account, keeping responses without an account or a team apart', () => {
    const component = overview([], [
      response({ user: { name: 'ann' }, app: 'myplanet-lite', lastUpdateTime: 30, team: { _id: 'team-1' } }),
      response({ user: { name: 'ann' }, app: 'myplanet-lite', lastUpdateTime: 10, parent: { teamId: 'team-2' } }),
      response({ user: { name: 'ann' }, source: 'planet-2', lastUpdateTime: 20 }),
      response({ user: { age: 30 }, app: 'public-link', lastUpdateTime: 20, team: { _id: 'team-1' } })
    ]);

    expect(component).toMatchObject({
      submitters: 2, withoutAccount: 1, teams: 2, withoutTeam: 1, firstSubmitted: 10, lastSubmitted: 30
    });
    expect(component.sources).toEqual([
      { label: 'myPlanet Lite', count: 2 }, { label: 'Planet', count: 1 }, { label: 'Public link', count: 1 }
    ]);
  });

  it('groups ratings by scale wherever they sit in the survey, lowest first, and leaves out unanswered ones', () => {
    const questions = [
      { type: 'ratingScale', body: 'Water', scaleMax: 5 }, { type: 'ratingScale', body: 'Skills' },
      { type: 'input', body: 'Why?' }, { type: 'ratingScale', body: 'Roads', scaleMax: 5 },
      { type: 'ratingScale', body: 'Power', scaleMax: 5 }
    ];

    expect(overview(questions, [ response({}, '4', '9', 'x', '2') ]).ratingScales).toEqual([
      { scaleMax: 5, ratings: [
        { index: 3, label: '4: Roads', answered: 1, mean: 2, width: 25 }, { index: 0, label: '1: Water', answered: 1, mean: 4, width: 75 }
      ] },
      { scaleMax: 9, ratings: [ { index: 1, label: '2: Skills', answered: 1, mean: 9, width: 100 } ] }
    ]);
  });

  it('lists the three most picked answers of each choice question, out of those who answered it', () => {
    const choices = [ 'Red', 'Blue', 'Green', 'Pink' ].map(text => ({ id: text, text }));
    const questions = [
      { type: 'selectMultiple', body: 'Colors', choices }, { type: 'textarea', body: 'Why?' }, { type: 'select', body: 'Best', choices }
    ];
    const submissions = [ [ 'Blue', 'Green', 'Pink' ], [ 'Blue', 'Green' ], [ 'Blue', 'Red', 'Green', 'Pink' ], [ 'Blue' ], [] ]
      .map(picked => response({}, picked));

    expect(overview(questions, submissions).topAnswers).toEqual([ { index: 0, title: '1: Colors', answered: 4, answers: [
      { label: 'Blue', count: 4, percent: 100 }, { label: 'Green', count: 3, percent: 75 }, { label: 'Pink', count: 2, percent: 50 }
    ] } ]);
  });
});

import { of, throwError } from 'rxjs';
import { TestBed } from '@angular/core/testing';

import { findDocuments } from '@shared/database/mango-queries';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';

import { SubmissionsService, SurveyPdfOptions } from './submissions.service';
import { attemptPasses } from '../courses/courses.utils';

describe('SubmissionsService survey exports', () => {
  let service: SubmissionsService;
  let dialogsLoadingService: { stop: ReturnType<typeof vi.fn>, status: { set: ReturnType<typeof vi.fn> } };
  let planetMessageService: { showAlert: ReturnType<typeof vi.fn>, showMessage: ReturnType<typeof vi.fn> };
  let pdfService: { download: ReturnType<typeof vi.fn> };
  let couchService: {
    post: ReturnType<typeof vi.fn>; findAll: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn>;
    updateDocument: ReturnType<typeof vi.fn>; datePlaceholder: string;
  };
  let coursesService: { updateProgress: ReturnType<typeof vi.fn> };

  const exam = {
    _id: 'team-survey-1',
    name: 'Team survey',
    teamId: 'team-1',
    questions: [ { body: 'Question' } ]
  };
  const submissionWithEmbeddedTeam = {
    _id: 'submission-1',
    androidId: 'android-1',
    answers: [ { value: 'Answer' } ],
    lastUpdateTime: 1,
    parent: { _id: exam._id, teamId: exam.teamId, questions: exam.questions },
    source: 'planet-1',
    user: { age: 20, gender: 'female' }
  };

  beforeEach(() => {
    dialogsLoadingService = { stop: vi.fn(), status: { set: vi.fn() } };
    planetMessageService = { showAlert: vi.fn(), showMessage: vi.fn() };
    pdfService = { download: vi.fn().mockResolvedValue(undefined) };
    couchService = { post: vi.fn(), findAll: vi.fn(), get: vi.fn(), updateDocument: vi.fn(), datePlaceholder: 'NOW' };
    coursesService = { updateProgress: vi.fn() };
    service = new SubmissionsService(
      couchService as any,
      { configuration: { name: 'Planet', code: 'planet-1' } } as any,
      coursesService as any,
      {} as any,
      planetMessageService as any,
      dialogsLoadingService as any,
      { getChildPlanets: vi.fn().mockReturnValue(of([])) } as any,
      {} as any,
      pdfService as any,
      TestBed.inject(MarkdownRenderService),
      'en-US'
    );
  });

  it('starts each recorded response fresh without looking up an earlier submission', () => {
    const user = { name: 'recorder' };
    const team = { _id: 'team-1', name: 'Team', type: 'team' };
    const recording = { parentId: exam._id, parent: exam, user, type: 'survey', team };
    service.startNewSubmission(recording);
    service.submission.answers.push({ value: 'First person' });
    const firstSubmission = service.submission;

    service.startNewSubmission(recording);

    expect(service.submission).not.toBe(firstSubmission);
    expect(service.submission.answers).toEqual([]);
    expect(service.submission.team).toEqual(team);
    expect(couchService.post).not.toHaveBeenCalled();
  });

  it('moves to the next question in order, and past the last one back to the first still missing', () => {
    const submission = { answers: [ undefined, { passed: true }, { passed: true } ], parent: { questions: [ {}, {}, {}, {} ] } };

    expect(service.nextQuestion(submission, 0, 'passed')).toBe(1);
    expect(service.nextQuestion(submission, 3, 'passed')).toBe(0);
    const answered = { ...submission, answers: [ 1, 2, 3, 4 ].map(() => ({ passed: true })) };
    expect(service.nextQuestion(answered, 1, 'passed', false)).toBe(2);
  });

  describe('opening a test', () => {
    const testCopy = (_rev: string, marks: (number | string)[] = [ 10 ], passingPercentage: number | string = 80) =>
      ({ _rev, questions: marks.map(m => ({ marks: m })), passingPercentage });
    const open = (docs: any[], parent = testCopy('2-b'), type = 'exam') => {
      couchService.findAll.mockReturnValue(of(docs));
      const updated = vi.fn();
      service.submissionUpdated$.subscribe(updated);
      service.openSubmission({ parentId: 'exam-1@course-1', parent, user: { name: 'learner' }, type });
      return updated.mock.calls[0][0];
    };
    const selector = () => couchService.findAll.mock.calls[0][1].selector;

    it('counts attempts from an older revision and still opens a fresh pending attempt on the current one', () => {
      const { submission, attempts, passed } = open([
        { _id: 'graded', status: 'complete', grade: 8, parent: testCopy('1-a'), answers: [ {} ] },
        { _id: 'waiting', status: 'requires grading', grade: 0, parent: testCopy('1-a'), answers: [ {} ] },
        { _id: 'abandoned', status: 'pending', grade: 0, parent: testCopy('1-a'), answers: [ {} ] }
      ]);

      expect(selector()).not.toHaveProperty([ 'parent._rev' ]);
      expect(attempts).toBe(2);
      expect(passed).toBe(true);
      expect(submission._id).toBeUndefined();
      expect(submission.parent._rev).toBe('2-b');
      expect(submission.answers).toEqual([]);
    });

    it('resumes the unfinished attempt on the current revision', () => {
      const { submission, attempts } = open([
        { _id: 'abandoned', status: 'pending', grade: 0, parent: testCopy('1-a'), answers: [ {} ] },
        { _id: 'current', status: 'pending', grade: 0, parent: testCopy('2-b'), answers: [ {} ] }
      ]);

      expect(submission._id).toBe('current');
      expect(attempts).toBe(0);
    });

    it('passes on any attempt that passed its own copy, even one scoring less than a failed attempt', () => {
      const { passed } = open([
        { _id: 'stricter', status: 'complete', grade: 9, parent: testCopy('1-a', [ 10 ], 100), answers: [] },
        { _id: 'lowered', status: 'complete', grade: 8, parent: testCopy('2-b', [ 10 ], 80), answers: [] }
      ]);

      expect(passed).toBe(true);
    });

    it('keeps a survey response tied to the revision it answered', () => {
      open([], testCopy('2-b'), 'survey');

      expect(selector()['parent._rev']).toBe('2-b');
    });

    it.each([
      [ 'at exactly the pass mark', 'complete', 29, testCopy('1-a', [ 50 ], 58), true ],
      [ 'below the pass mark', 'complete', 7, testCopy('1-a', [ 10 ], 80), false ],
      [ 'graded zero against a zero pass mark', 'complete', 0, testCopy('1-a', [ 10 ], 0), true ],
      [ 'unfinished, against a zero pass mark', 'pending', 10, testCopy('1-a', [ 10 ], 0), false ],
      [ 'waiting for grading, against a zero pass mark', 'requires grading', 10, testCopy('1-a', [ 10 ], 0), false ],
      [ 'on a test with no questions', 'complete', 0, testCopy('1-a', [], 0), false ],
      [ 'from myPlanet, below full marks', 'complete', 1, testCopy('1-a', [ '', '' ], ''), false ],
      [ 'from myPlanet, at full marks', 'complete', 2, testCopy('1-a', [ '', '' ], ''), true ]
    ])('judges an attempt %s', (_, status, grade, parent, passes) => {
      expect(attemptPasses({ status, grade, parent })).toBe(passes);
    });
  });

  describe('finishing a test', () => {
    const learner = { name: 'learner', _id: 'org.couchdb.user:learner' };
    const attempt = (marks: (number | string)[], passingPercentage: number | string) => ({
      type: 'exam', parentId: 'exam-1@course-1', user: learner, status: 'requires grading', grade: 1,
      parent: { questions: marks.map(m => ({ marks: m })), passingPercentage },
      answers: [ { value: 'yes', grade: 1 }, { value: 'because' } ]
    });

    beforeEach(() => {
      couchService.updateDocument.mockReturnValue(of({ id: 'attempt-1', rev: '2-a' }));
      couchService.get.mockReturnValue(of({ steps: [ {}, { exam: { _id: 'exam-1' } } ] }));
    });

    it.each([
      [ 'at its pass mark with an answer marked Incorrect', attempt([ 1, 1 ], 50), 0, 1 ],
      [ 'from myPlanet with every answer marked Correct', attempt([ '', '' ], ''), 1, 2 ]
    ])('saves the step as passed once the last grade is saved, %s', (_, submission, lastGrade, grade) => {
      service.submission = submission;
      service.submitGrade(lastGrade, 1, '').subscribe();

      expect(couchService.updateDocument).toHaveBeenCalledWith('submissions', expect.objectContaining({ status: 'complete', grade }));
      expect(coursesService.updateProgress).toHaveBeenCalledWith({ courseId: 'course-1', stepNum: 2, passed: true }, learner._id);
    });

    it('steps through a complete attempt in order when re-grading it, and finishes after the last question', () => {
      const saved = vi.fn();
      service.submission = { ...attempt([ 1, 1 ], 50), status: 'complete', grade: 2,
        answers: [ { value: 'yes', grade: 1 }, { value: 'because', grade: 1 } ] };

      service.submitGrade(0, 0, 'Check the units').subscribe(saved);
      expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ nextQuestion: 1 }));
      expect(couchService.updateDocument).toHaveBeenLastCalledWith('submissions', expect.objectContaining({
        status: 'complete',
        grade: 1,
        answers: [ { value: 'yes', grade: 0, gradeComment: 'Check the units' }, { value: 'because', grade: 1 } ]
      }));

      service.submitGrade(1, 1, '').subscribe(saved);
      expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ nextQuestion: -1 }));
    });

    it('returns to the list once a first grading saves the last grade', () => {
      const saved = vi.fn();
      service.submission = attempt([ 1, 1 ], 50);

      service.submitGrade(1, 1, '').subscribe(saved);
      expect(saved).toHaveBeenCalledWith(expect.objectContaining({ nextQuestion: -1 }));
    });

    it('leaves progress alone when the attempt fails to save', () => {
      couchService.updateDocument.mockReturnValue(throwError(() => new Error('conflict')));
      service.submission = attempt([ 1, 1 ], 50);
      service.submitGrade(1, 1, '').subscribe({ error: () => {} });

      expect(coursesService.updateProgress).not.toHaveBeenCalled();
    });

    it.each([
      [ 'a survey', { type: 'survey', parentId: 'survey-1@course-1', answers: [ { value: 'fine' } ] }, 0 ],
      [
        'a test removed from its step',
        { ...attempt([ 1, 1 ], 50), parentId: 'exam-2@course-1', answers: [ { grade: 1 }, { grade: 1 } ] },
        1
      ]
    ])('saves no progress for %s', (_, submission, courseLookups) => {
      service.updateSubmission({ ...submission, user: learner }, false, -1).subscribe();

      expect(couchService.get).toHaveBeenCalledTimes(courseLookups);
      expect(coursesService.updateProgress).not.toHaveBeenCalled();
    });
  });

  it('labels the account columns as the collector\'s, numbers questions on one line, and reads answers by position', () => {
    const survey = { ...exam, questions: [ { body: 'Question' }, { body: '### Section 2\n\nSecond' } ] };
    const submission = {
      ...submissionWithEmbeddedTeam, lastUpdateTime: new Date(2026, 10, 30, 9, 5).getTime(),
      user: { name: 'collector', gender: 'female' }, answers: [ { value: [ 'Well', 'Tap' ] } ]
    };

    const { columns, rows } = service.surveyTable(survey, [ submission ], new Map());

    expect(columns.slice(0, 3)).toEqual([ 'Submitted by', 'Submitted by: gender', 'Submitted by: age' ]);
    expect(columns.slice(-2)).toEqual([ '1: Question', '2: Section 2 Second' ]);
    expect(rows[0]).toMatchObject({ 'Submitted by': 'collector', Date: '2026-11-30 09:05', '1: Question': 'Well, Tap' });
    expect(rows[0]['2: Section 2 Second']).toBe('');
  });

  it('names the team the page resolved for a response that carries only its parent\'s team id', () => {
    const teamNames = new Map([ [ 'team-1', 'Village team' ] ]);

    expect(service.surveyTable(exam, [ submissionWithEmbeddedTeam ], teamNames).rows[0].Group).toBe('Village team');
    expect(service.responseHtml(exam, submissionWithEmbeddedTeam, 0, [], teamNames)).toContain('Village team');
  });

  const exportPdf = (options: SurveyPdfOptions) =>
    service.exportSurveyPdf(exam, [ submissionWithEmbeddedTeam ], options, '', new Map(), null);
  const pdfContent = () => pdfService.download.mock.lastCall[0].content;

  it('exports the charts without a section per response by default', async () => {
    const buildCharts = vi.spyOn(service, 'buildChartSection').mockResolvedValue(undefined);

    await exportPdf({ includeCharts: true, includeResponses: false, includeAnalysis: false });

    expect(buildCharts).toHaveBeenCalled();
    expect(pdfContent().some(node => node.pageBreak === 'before' && node.html)).toBe(false);
    expect(dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
  });

  it('leaves the charts out when unticked', async () => {
    const buildCharts = vi.spyOn(service, 'buildChartSection');

    await exportPdf({ includeCharts: false, includeResponses: true, includeAnalysis: false });

    expect(buildCharts).not.toHaveBeenCalled();
  });

  it('explains percentages over 100% under a compared pick-several chart, in place of the overall breakdown', async () => {
    vi.spyOn(service, 'generateChartImage').mockResolvedValue('image');
    const survey = { questions: [ { type: 'selectMultiple', body: 'Water?', choices: [ { id: 'well', text: 'Well' } ] } ] };
    const submissions = [ { answers: [ { value: [ { id: 'well', text: 'Well' } ] } ] } ];
    const byTeam = { value: 'team', label: 'Team', groups: [ { key: 'a', label: 'A' } ], keyOf: () => 'a' };
    const compared: any[] = [];
    const overall: any[] = [];

    await service.buildChartSection(survey, submissions, compared, byTeam);
    await service.buildChartSection(survey, submissions, overall, null);

    expect(compared.at(-1).text).toContain('more than 100%');
    expect(compared.some(({ stack }) => stack)).toBe(false);
    expect(overall.some(({ stack }) => stack)).toBe(true);
  });

  it('adds a table of the figures under a compared chart only when it is too tall to print legibly', async () => {
    vi.spyOn(service, 'generateChartImage').mockResolvedValue('image');
    const survey = { questions: [ { type: 'ratingScale', body: 'Roads?', scaleMax: 9 } ] };
    const submissions = Array.from({ length: 6 }, (_, team) => ({ team, answers: [ { value: '9' } ] }));
    const tables = async (teams: number) => {
      const groups = Array.from({ length: teams }, (_, team) => ({ key: `${team}`, label: `Team ${team}` }));
      const content: any[] = [];
      const byTeam = { value: 'team', label: 'Team', groups, keyOf: ({ team }) => `${team}` };
      await service.buildChartSection(survey, submissions, content, byTeam);
      return content.filter(({ table }) => table).map(({ table }) => table.body);
    };

    expect(await tables(2)).toEqual([]);
    const [ firstFive, last ] = await tables(6);
    expect(firstFive).toHaveLength(10);
    expect(firstFive[9]).toEqual([ '9', ...Array(5).fill('100% (1)') ]);
    expect(last[0]).toEqual([ '', 'Team 5 (1, indicative) · mean 9' ]);
    expect(last[1]).toEqual([ '1', '0%' ]);
  });

  it('adds one section per response, headed by who submitted it, when asked', async () => {
    await exportPdf({ includeCharts: false, includeResponses: true, includeAnalysis: false });

    const sections = pdfContent().filter(node => node.pageBreak === 'before' && node.html);
    expect(sections).toHaveLength(1);
    expect(sections[0].html).toContain('Submitted by:');
  });

  it('stops the loading wheel and alerts when the PDF export fails', async () => {
    pdfService.download.mockRejectedValue(new Error('offline'));

    await exportPdf({ includeCharts: false, includeResponses: false, includeAnalysis: false });

    expect(dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
    expect(planetMessageService.showAlert).toHaveBeenCalled();
  });

  it('says under the AI analysis when the AI cut it off', async () => {
    vi.spyOn(service, 'analyseResponses').mockResolvedValue({ chat: 'Partial analysis', truncated: true });

    await exportPdf({ includeCharts: false, includeResponses: false, includeAnalysis: true });

    const notice = 'The AI reached its length limit, so this reply is cut off.';
    expect(pdfContent()).toContainEqual(expect.objectContaining({ text: notice }));
  });

  it('hands the survey description over as markdown', async () => {
    await service.exportSurveyPdf({ ...exam, description: '## Welcome' }, [ submissionWithEmbeddedTeam ],
      { includeCharts: false, includeResponses: false, includeAnalysis: false }, '', new Map(), null);

    expect(pdfContent()).toContainEqual({ markdown: '## Welcome' });
  });

  it('assembles response PDF content as HTML with alignment classes, numbering questions without a label', () => {
    const html = service.responseHtml(exam, submissionWithEmbeddedTeam, 0, [], new Map());

    expect(html).toContain('<strong>1:</strong>');
    expect(html).not.toContain('Question 1');
    expect(html).not.toContain('Response 1');
    expect(html).toContain('<h3>');
    expect(html).toContain('markdown-align-left');
    expect(html).toContain('markdown-align-right');
    expect(html).not.toContain('style="text-align');
    expect(html).not.toContain('###');
  });

  describe('the exported age', () => {

    const submitted = new Date(2026, 8, 4).valueOf();

    const exportedAgeOf = (user: any) => service.surveyTable(
      exam, [ { ...submissionWithEmbeddedTeam, lastUpdateTime: submitted, user } ], new Map()
    ).rows[0]['Submitted by: age'];

    it('counts the years lived at submission when the submission carries a birth date', () => {
      expect(exportedAgeOf({ birthDate: new Date(1998, 8, 4).toJSON(), age: 12 })).toBe(28);
    });

    it('falls back to the age myPlanet sent when there is no birth date', () => {
      expect(exportedAgeOf({ age: 20 })).toBe(20);
    });

    it('exports an age of zero rather than calling it unknown', () => {
      expect(exportedAgeOf({ age: 0 })).toBe(0);
    });

    it('exports N/A when the age is blank or missing', () => {
      expect(exportedAgeOf({ age: '' })).toBe('N/A');
      expect(exportedAgeOf({})).toBe('N/A');
    });

  });

  it('streams the AI analysis unsaved, without the collector\'s age and gender, saying when it thinks or was cut off', async () => {
    const streamPrompt = vi.fn().mockReturnValue(of(
      { type: 'thinking', text: 'Reading' }, { type: 'partial', response: 'Analy' },
      { type: 'final', completionText: 'Analysis', truncated: true }
    ));
    (service as any).chatService = { streamPrompt };

    const analysis = await service.analyseResponses(
      { name: 'Water', questions: [ { body: 'Where from?', type: 'input' } ] },
      [
        { answers: [ { value: 'Well' } ], user: { name: 'ann', age: 34, gender: 'female' } },
        { answers: [ { value: 'Well' } ], user: {} }, { answers: [], user: {} }
      ],
      new Map()
    );

    const [ { content, save } ] = streamPrompt.mock.calls[0];
    expect(save).toBe(false);
    expect(content).toContain('"answered":2,"skipped":1,"answers":[{"label":"Well","count":2}]');
    expect(content).toContain('in this language: American English');
    expect(content).not.toMatch(/"age"|"gender"|undefined/);
    expect(analysis).toEqual({ chat: 'Analysis', truncated: true });
    expect(dialogsLoadingService.status.set.mock.calls.map(([ status ]) => status))
      .toEqual([ 'AI is thinking...', 'AI is writing...', 'AI is writing...', null ]);
  });

  it('counts a team\'s responses saved without its name as the same team in the AI analysis', async () => {
    const streamPrompt = vi.fn().mockReturnValue(of({ type: 'final', completionText: 'Analysis' }));
    (service as any).chatService = { streamPrompt };
    const choices = [ 'Yes', 'No' ].map(text => ({ id: text, text }));
    const responses = (value: string, fields: object) =>
      Array.from({ length: 20 }, () => ({ answers: [ { value } ], user: {}, ...fields }));

    await service.analyseResponses(
      { name: 'Water', questions: [ { body: 'Tap?', type: 'select', choices } ] },
      [ ...responses('Yes', { team: { _id: 'team-1', name: 'Wells' } }), ...responses('No', { parent: { teamId: 'team-1' } }) ],
      new Map()
    );

    expect(streamPrompt.mock.calls[0][0].content).toContain('"groupFindings":[]');
  });

  it('loads survey results with one trimmed query per survey copy', () => {
    couchService.findAll.mockImplementation((db: string, query: any) =>
      of(db === 'exams' ? [ { _id: 'copy-1' } ] : [ { _id: `answer to ${query.selector['parent._id']}` } ]));
    const loaded = vi.fn();
    service.submissionsUpdated$.subscribe(loaded);

    service.updateSubmissions({ surveyId: 'survey-1', type: 'survey', fields: [ '_id' ] });

    expect(loaded).toHaveBeenCalledWith([ { _id: 'answer to survey-1' }, { _id: 'answer to copy-1' } ]);
    expect(couchService.findAll).toHaveBeenCalledWith(
      'submissions', findDocuments({ 'parent._id': 'copy-1', type: 'survey', status: 'complete' }, [ '_id' ]), {}
    );
  });
});

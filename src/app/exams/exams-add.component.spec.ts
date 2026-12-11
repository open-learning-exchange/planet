import { FormBuilder } from '@angular/forms';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { CouchService } from '@shared/database/couchdb.service';
import { MarkdownImagesService } from '@shared/markdown/markdown-images.service';

import { ExamsAddComponent } from './exams-add.component';
import { ExamsService } from './exams.service';

describe('ExamsAddComponent', () => {
  const image = { resourceId: 'res-1', filename: 'diagram.png', markdown: '![diagram](resources/res-1/diagram.png)' };
  const exam = {
    _id: 'exam-1',
    _rev: '1-a',
    name: 'Exam',
    description: '',
    passingPercentage: 100,
    type: 'courses',
    teamShareAllowed: false,
    questions: [ { body: `Look at ${image.markdown}`, type: 'input', marks: 1, choices: [] } ],
    images: [ image ]
  };

  const createComponent = (params: { type: string, id?: string }, couchService: any, course: any = {}, submissions: any[] = []) => {
    const route = { snapshot: { paramMap: { get: (key: string) => params[key] }, url: [ { path: params.id ? 'update' : 'exam' } ] } };
    const router = { url: params.id ? `/courses/update/${params.type}/${params.id}` : '/courses/exam', navigateByUrl: vi.fn() };
    const fb = new FormBuilder().nonNullable;
    const userService = { get: () => ({ name: 'editor' }) };
    const examsService = new ExamsService(fb, couchService, userService as any, { configuration: { code: 'local' } } as any);
    const messages = { showMessage: vi.fn(), showAlert: vi.fn() };
    const component = new ExamsAddComponent(
      router as any,
      route as any,
      fb,
      couchService,
      { isUnique$: () => of(null) } as any,
      messages as any,
      { course, stepIndex: 0, storeMarkdownImages: (doc: any) => doc } as any,
      examsService,
      {} as any,
      {} as any,
      { getSubmissions: () => of(submissions) } as any,
      {} as any,
      new MarkdownImagesService(),
      { start: vi.fn(), stop: vi.fn() } as any
    );
    return { component, examsService, messages, router };
  };

  it('keeps saved images when an exam is updated without opening its questions', () => {
    const { component } = createComponent({ type: 'exam', id: exam._id }, { get: vi.fn().mockReturnValue(of(exam)) });
    const addExam = vi.spyOn(component, 'addExam').mockImplementation(() => {});

    component.ngOnInit();
    component.onSubmit();

    expect(addExam.mock.calls[0][0]).toMatchObject({ images: [ image ], questions: [ { body: exam.questions[0].body } ] });
  });

  const savedAs = (id: string, rev: string) => (doc: any) => of({ id, rev, doc: { ...doc, _id: id, _rev: rev } });

  const teamSurvey = {
    ...exam, _id: 'survey-1', type: 'surveys', teamId: 'team-1', sourceSurveyId: 'source-1',
    publicAccess: true, isArchived: false, createdDate: 1000, createdBy: 'author'
  };

  it('keeps the fields the form does not own when a survey is updated', () => {
    const { component } = createComponent({ type: 'survey', id: teamSurvey._id }, { get: vi.fn().mockReturnValue(of(teamSurvey)) });
    const addExam = vi.spyOn(component, 'addExam').mockImplementation(() => {});

    component.ngOnInit();
    component.examForm.patchValue({ name: 'Renamed' });
    component.onSubmit();

    expect(component.pageType).toBe('Update');
    expect(addExam.mock.calls[0][0]).toMatchObject({
      _id: 'survey-1', _rev: '1-a', name: 'Renamed', teamId: 'team-1', sourceSurveyId: 'source-1',
      publicAccess: true, isArchived: false, createdDate: 1000, createdBy: 'author'
    });
  });

  it('starts a copy of an answered survey without its public link, dates or source, in the same team', () => {
    const { component } = createComponent(
      { type: 'survey', id: teamSurvey._id }, { get: vi.fn().mockReturnValue(of(teamSurvey)) }, {}, [ {} ]
    );
    const addExam = vi.spyOn(component, 'addExam').mockImplementation(() => {});

    component.ngOnInit();
    component.onSubmit();

    const saved = addExam.mock.calls[0][0];
    expect(component.pageType).toBe('Copy');
    expect(saved).toMatchObject({ name: 'Exam - COPY', teamId: 'team-1' });
    [ '_id', '_rev', 'publicAccess', 'isArchived', 'createdDate', 'createdBy', 'sourceSurveyId' ]
      .forEach(field => expect(saved).not.toHaveProperty(field));
  });

  it('writes the loaded survey back with only the form fields replaced, saved after saved', () => {
    const couchService = new CouchService({} as any, {} as any);
    vi.spyOn(couchService, 'get').mockReturnValue(of({ ...teamSurvey, sourcePlanet: 'nation' }));
    vi.spyOn(couchService, 'findAll').mockReturnValue(of([]));
    vi.spyOn(couchService, 'currentTime').mockReturnValue(of(5000));
    const post = vi.spyOn(couchService, 'post')
      .mockImplementation((_db, doc) => of({ id: doc._id, rev: `${parseInt(doc._rev, 10) + 1}-x` }));
    const { component } = createComponent({ type: 'survey', id: teamSurvey._id }, couchService, { steps: [ {} ] });

    component.ngOnInit();
    component.examForm.patchValue({ name: 'Renamed' });
    component.onSubmit();
    component.onSubmit();

    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1]).toMatchObject({
      _id: 'survey-1', _rev: '2-x', name: 'Renamed', teamId: 'team-1', sourceSurveyId: 'source-1', publicAccess: true,
      createdDate: 1000, createdBy: 'author', updatedDate: 5000, sourcePlanet: 'nation'
    });
  });

  it('makes an adopted survey its own when its questions change', () => {
    const { component } = createComponent({ type: 'survey', id: teamSurvey._id }, { get: vi.fn().mockReturnValue(of(teamSurvey)) });
    const addExam = vi.spyOn(component, 'addExam').mockImplementation(() => {});

    component.ngOnInit();
    component.questions.at(0).controls.body.setValue('A different question');
    component.onSubmit();

    expect(addExam.mock.calls[0][0]).not.toHaveProperty('sourceSurveyId');
    expect(addExam.mock.calls[0][0]).toMatchObject({ teamId: 'team-1', publicAccess: true });
  });

  it('keeps an adopted survey on its source when only rating point labels change', () => {
    const ratingSurvey = { ...teamSurvey, questions: [ { body: 'Rate it', type: 'ratingScale', marks: 1, choices: [], scaleMax: 5 } ] };
    const { component } = createComponent({ type: 'survey', id: ratingSurvey._id }, { get: vi.fn().mockReturnValue(of(ratingSurvey)) });
    const addExam = vi.spyOn(component, 'addExam').mockImplementation(() => {});

    component.ngOnInit();
    component.questions.at(0).controls.scaleLabels.patchValue([ ' Low ', '', '', '', 'High', '', '', '', 'Past the scale' ]);
    component.onSubmit();

    expect(addExam.mock.calls[0][0]).toMatchObject({
      sourceSurveyId: 'source-1', questions: [ { scaleMax: 5, scaleLabels: [ 'Low', '', '', '', 'High' ] } ]
    });
  });

  it('refreshes the stored course copy, _rev included, on every in-place save of a test', () => {
    let course: any = { _id: 'course-1', _rev: '3-c', steps: [ { exam: { _id: 'exam-1', _rev: '1-a' } }, { exam: { _id: 'exam-2' } } ] };
    const couchService = {
      get: vi.fn((path: string) => of(path.startsWith('courses/') ? course : exam)),
      findAll: vi.fn().mockReturnValue(of([])),
      updateDocument: vi.fn((_db: string, doc: any) => {
        course = { ...doc, _rev: '4-d' };
        return of({});
      })
    };
    const { component, examsService, messages } = createComponent(
      { type: 'exam', id: exam._id }, couchService, { courseId: 'course-1', steps: [ {} ] }
    );
    vi.spyOn(examsService, 'createExamDocument')
      .mockImplementationOnce(savedAs('exam-1', '2-b'))
      .mockImplementationOnce(savedAs('exam-1', '3-b'));

    component.ngOnInit();
    component.onSubmit();
    component.onSubmit();

    expect(couchService.updateDocument).toHaveBeenCalledTimes(2);
    expect(couchService.updateDocument).toHaveBeenNthCalledWith(1, 'courses', expect.objectContaining({
      _rev: '3-c',
      steps: [ { exam: expect.objectContaining({ _id: 'exam-1', _rev: '2-b', totalMarks: 1 }) }, { exam: { _id: 'exam-2' } } ]
    }));
    expect(couchService.updateDocument).toHaveBeenNthCalledWith(2, 'courses', expect.objectContaining({
      _rev: '4-d',
      steps: [ { exam: expect.objectContaining({ _id: 'exam-1', _rev: '3-b' }) }, { exam: { _id: 'exam-2' } } ]
    }));
    expect(messages.showMessage.mock.calls).toEqual([ [ 'Test updated successfully' ], [ 'Test updated successfully' ] ]);
  });

  it('asks for a course Submit and still returns when the stored course does not have the test yet', () => {
    const couchService = {
      get: vi.fn((path: string) => of(path.startsWith('courses/') ? { steps: [ { exam: { _id: 'exam-2' } } ] } : exam)),
      findAll: vi.fn().mockReturnValue(of([])),
      updateDocument: vi.fn()
    };
    const { component, examsService, messages, router } = createComponent(
      { type: 'exam', id: exam._id }, couchService, { courseId: 'course-1', steps: [ {} ] }
    );
    vi.spyOn(examsService, 'createExamDocument').mockImplementation(savedAs('exam-1', '2-b'));

    component.ngOnInit();
    component.onSubmit(true);

    expect(couchService.updateDocument).not.toHaveBeenCalled();
    expect(messages.showMessage).toHaveBeenCalledWith('Test saved. Submit the course to publish it.');
    expect(router.navigateByUrl).toHaveBeenCalled();
  });

  it.each([
    [ 'new', { type: 'survey' }, [], 'Add' ],
    [ 'copied', { type: 'survey', id: 'survey-1' }, [ {} ], 'Copy' ]
  ])('leaves the stored course alone when a %s survey is saved to a step', (_label, params, submissions, pageType) => {
    const couchService = { findAll: vi.fn().mockReturnValue(of([])), get: vi.fn().mockReturnValue(of(exam)), updateDocument: vi.fn() };
    const { component, examsService, messages } = createComponent(
      params, couchService, { courseId: 'course-1', steps: [ {} ] }, submissions
    );
    vi.spyOn(examsService, 'createExamDocument').mockImplementation(savedAs('survey-2', '1-a'));

    component.ngOnInit();
    component.onSubmit();

    expect(component.pageType).toBe(pageType);
    expect(couchService.get).not.toHaveBeenCalledWith('courses/course-1');
    expect(messages.showMessage).toHaveBeenCalledWith('Survey saved. Submit the course to publish it.');
  });
});

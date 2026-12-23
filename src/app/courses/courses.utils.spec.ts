import { remapCourseProgressDocs, stepNumberMap, stepOrderSignature, surveyButtonText } from './courses.utils';

describe('surveyButtonText', () => {
  const response = (status: string, answers: any[] = [], rev = '2-b') => ({ parentId: 's1@c1', parent: { _rev: rev }, status, answers });

  it.each([
    [ 'take', [] ],
    [ 'take', [ response('pending') ] ],
    [ 'continue', [ response('pending', [ 'a' ]) ] ],
    [ 'retake', [ response('pending', [ 'a' ]), response('complete') ] ],
    [ 'take', [ response('complete', [ 'a' ], '1-a') ] ]
  ])('shows %s', (text, responses) => {
    expect(surveyButtonText(responses, 's1@c1', '2-b')).toBe(text);
  });
});

describe('remapCourseProgressDocs', () => {
  it('remaps moved steps preserving updatedDate, moves docs of removed steps to step 0, and skips unchanged or out-of-range docs', () => {
    const stepMap = stepNumberMap([
      { stepTitle: 'Step C', originStepNum: 3 },
      { stepTitle: 'New Step' },
      { stepTitle: 'Step A', originStepNum: 1 }
    ]);
    const docs = [
      { _id: 'p1', stepNum: 1, passed: true, updatedDate: 1000 },
      { _id: 'p2', stepNum: 2, passed: true, createdDate: 500, updatedDate: 2000 },
      { _id: 'p3', stepNum: 3, passed: true, updatedDate: 3000 },
      { _id: 'p0', stepNum: 0, passed: false, updatedDate: 4000 }
    ];

    expect(remapCourseProgressDocs(docs, stepMap, 3)).toEqual([
      { _id: 'p1', stepNum: 3, passed: true, updatedDate: 1000 },
      { _id: 'p2', stepNum: 0, passed: false, createdDate: 500, updatedDate: 2000 },
      { _id: 'p3', stepNum: 1, passed: true, updatedDate: 3000 }
    ]);
  });

  it('omits docs whose step number did not change', () => {
    const stepMap = stepNumberMap([
      { stepTitle: 'Step A', originStepNum: 1 },
      { stepTitle: 'Step C', originStepNum: 3 },
      { stepTitle: 'Step B', originStepNum: 2 }
    ]);
    const docs = [
      { _id: 'p1', stepNum: 1, passed: true, updatedDate: 1000 },
      { _id: 'p2', stepNum: 2, passed: false, updatedDate: 2000 }
    ];

    expect(remapCourseProgressDocs(docs, stepMap, 3)).toEqual([
      { _id: 'p2', stepNum: 3, passed: false, updatedDate: 2000 }
    ]);
  });
});

describe('stepOrderSignature', () => {
  it('stays equal across exam revision edits and changes when step order changes', () => {
    const stepA = { stepTitle: 'Step A', description: 'Intro', exam: { _id: 'exam-1', _rev: '1-a' } };
    const stepB = { stepTitle: 'Step B', description: '', survey: { _id: 'survey-1' } };
    const editedA = { ...stepA, exam: { _id: 'exam-1', _rev: '2-b', questions: [ { body: 'Q' } ] } };

    expect(stepOrderSignature([ editedA, stepB ])).toBe(stepOrderSignature([ stepA, stepB ]));
    expect(stepOrderSignature([ stepB, stepA ])).not.toBe(stepOrderSignature([ stepA, stepB ]));
  });
});

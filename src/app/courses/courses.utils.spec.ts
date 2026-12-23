import { blockingStepIndex, surveyButtonText } from './courses.utils';

describe('blockingStepIndex', () => {
  const test = (passingRequired = false) => ({ exam: { _id: 'e1', questions: [ {} ] }, passingRequired });
  const attempted = new Set([ 'e1@c1' ]);

  it.each([
    [ 'an unattempted test', test(), [ { stepNum: 2, passed: false } ], new Set<string>(), 1 ],
    [ 'a test attempted in another course', test(), [], new Set([ 'e1@c2' ]), 1 ],
    [ 'an attempted test', test(), [], attempted, -1 ],
    [ 'a pass saved without an attempt here', test(), [ { stepNum: 2, passed: true } ], new Set<string>(), -1 ],
    [ 'an unattempted test while the attempts are unknown', test(), [], undefined, -1 ],
    [ 'an attempted test that must be passed', test(true), [], attempted, 1 ],
    [ 'a test that must be passed while the attempts are unknown', test(true), [], undefined, 1 ],
    [ 'a test with no questions', { exam: { _id: 'e1', questions: [] } }, [], new Set<string>(), -1 ]
  ])('for %s', (_, step, progress, attemptedTests, blocking) => {
    expect(blockingStepIndex({ _id: 'c1', steps: [ {}, step, {} ] }, progress, attemptedTests)).toBe(blocking);
  });
});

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

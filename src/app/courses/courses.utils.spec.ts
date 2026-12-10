import { surveyButtonText } from './courses.utils';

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

import { environment } from '../../../environments/environment';
import { coverUrl } from './cover';

describe('coverUrl', () => {
  const course = { _id: 'c1', coverFileName: 'my cover.png' };

  it('points at the local database', () => {
    expect(coverUrl('courses', course)).toBe(`${environment.couchAddress}/courses/c1/my%20cover.png`);
  });

  it('points at the parent when given its domain', () => {
    expect(coverUrl('courses', course, 'nation.example/db'))
      .toBe(`${environment.parentProtocol}://nation.example/db/courses/c1/my%20cover.png`);
  });

  it('is empty without a cover', () => {
    expect(coverUrl('courses', { _id: 'c1' })).toBe('');
  });
});

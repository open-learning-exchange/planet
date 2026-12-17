import { concat, of, throwError } from 'rxjs';

import { StateService } from '@shared/state.service';
import { SyncService } from './sync.service';

describe('SyncService replicatorsArrayWithTags', () => {
  const firstPage = Array.from({ length: 1000 }, (_, i) => ({ _id: `tag${i}` }));
  const lastPage = [ { _id: 'last' } ];

  const setup = (pages) => {
    const couchService = { get: () => of({ last_seq: '1', results: [] }), findAllStream: () => pages };
    const service = new SyncService(
      {} as any, new StateService(couchService as any), {} as any, {} as any, {} as any, {} as any
    );
    const createReplicatorsArray = vi.spyOn(service, 'createReplicatorsArray');
    service.replicatorsArrayWithTags([], 'pull', 'parent').subscribe();
    return createReplicatorsArray;
  };

  it('waits for every page of tags', () => {
    expect(setup(of(firstPage, lastPage)).mock.calls).toEqual([ [ [], 'pull', [ ...firstPage, ...lastPage ] ] ]);
  });

  it('stops when a later page of tags fails', () => {
    expect(setup(concat(of(firstPage), throwError(() => new Error('offline'))))).not.toHaveBeenCalled();
  });
});

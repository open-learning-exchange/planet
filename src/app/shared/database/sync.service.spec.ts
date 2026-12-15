import { of } from 'rxjs';

import { SyncService } from './sync.service';

describe('SyncService replicatorsArrayWithTags', () => {
  it('waits for every page of tags', () => {
    const firstPage = [ { _id: 'a' } ];
    const allTags = [ ...firstPage, { _id: 'b' } ];
    const service = new SyncService(
      {} as any, { getCouchState: () => of(firstPage, allTags) } as any, {} as any, {} as any, {} as any, {} as any
    );
    const createReplicatorsArray = vi.spyOn(service, 'createReplicatorsArray');

    service.replicatorsArrayWithTags([], 'pull', 'parent').subscribe();

    expect(createReplicatorsArray.mock.calls).toEqual([ [ [], 'pull', allTags ] ]);
  });
});

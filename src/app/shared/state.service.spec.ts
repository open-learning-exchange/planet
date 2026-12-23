import { concat, of, Subject, throwError } from 'rxjs';

import { StateService } from './state.service';

describe('StateService combineChanges', () => {
  const service = new StateService(null as any);
  const docs = [ { _id: 'a', title: 'A' }, { _id: 'b', title: 'B' }, { _id: 'c', title: 'C' } ];

  it('replaces a changed doc in its position', () => {
    const changed = { _id: 'b', title: 'B2' };
    expect(service.combineChanges(docs, [ changed ], undefined)).toEqual([ docs[0], changed, docs[2] ]);
  });

  it('removes deleted docs and ignores deletions of unknown docs', () => {
    const changes = [ { _id: 'a', _deleted: true }, { _id: 'z', _deleted: true } ];
    expect(service.combineChanges(docs, changes, undefined)).toEqual([ docs[1], docs[2] ]);
  });

  it('appends new docs in change order', () => {
    const changes = [ { _id: 'e', title: 'E' }, { _id: 'd', title: 'D' } ];
    expect(service.combineChanges(docs, changes, undefined)).toEqual([ ...docs, ...changes ]);
  });

  it('sorts the merged list when a sort is given', () => {
    const changes = [ { _id: 'd', title: 'aa' } ];
    expect(service.combineChanges(docs, changes, { title: 'asc' }).map(doc => doc._id)).toEqual([ 'a', 'd', 'b', 'c' ]);
  });

  it('moves a changed doc to its new sorted place', () => {
    const changes = [ { _id: 'a', title: 'D' } ];
    expect(service.combineChanges(docs, changes, { title: 'asc' }).map(doc => doc._id)).toEqual([ 'b', 'c', 'a' ]);
  });

  it('leaves the first page in the order it arrived', () => {
    const page = [ { _id: 'b', title: 'B' }, { _id: 'a', title: 'A' } ];
    expect(service.combineChanges([], page, { title: 'asc' })).toEqual(page);
  });
});

describe('StateService getCouchState', () => {
  it('tells listeners when a request failed', () => {
    const service = new StateService({ get: () => throwError(() => new Error('offline')) } as any);
    const updates = [];
    service.couchStateListener('courses').subscribe(update => updates.push(update));

    service.getCouchState('courses', 'local').subscribe();

    expect(updates).toMatchObject([ { db: 'courses', planetField: 'local', failed: true } ]);
  });

  describe('with a list longer than one page', () => {
    const firstPage = Array.from({ length: 1000 }, (_, i) => ({ _id: `${i}` }));
    const lastPage = [ { _id: 'last' } ];
    const offline = throwError(() => new Error('offline'));
    const setup = () => {
      const couchService = {
        get: vi.fn(() => of({ results: [], last_seq: '1' }) as any),
        findAllStream: vi.fn(() => of(firstPage, lastPage) as any)
      };
      const service = new StateService(couchService as any);
      const updates = [];
      service.couchStateListener('resources').subscribe(update => updates.push(update));
      return { couchService, updates, load: () => service.getCouchState('resources', 'local').subscribe() };
    };

    it('loads the whole list again after a page fails', () => {
      const { couchService, updates, load } = setup();
      couchService.findAllStream.mockReturnValueOnce(concat(of(firstPage), offline));

      load();
      expect(updates.at(-1)).toMatchObject({ failed: true, newData: firstPage });

      load();
      expect(couchService.findAllStream).toHaveBeenCalledTimes(2);
      expect(updates.at(-1).newData).toEqual([ ...firstPage, ...lastPage ]);
    });

    it('keeps the loaded rows when the next attempt fails too', () => {
      const { couchService, updates, load } = setup();
      couchService.findAllStream.mockReturnValueOnce(concat(of(firstPage), offline));
      load();

      couchService.get.mockReturnValueOnce(offline);
      load();
      expect(updates.at(-1)).toMatchObject({ failed: true, newData: firstPage });

      load();
      expect(updates.at(-1).newData).toEqual([ ...firstPage, ...lastPage ]);
    });

    it('drops rows deleted before the next attempt', () => {
      const { couchService, updates, load } = setup();
      couchService.findAllStream.mockReturnValueOnce(concat(of(firstPage), offline));
      load();

      const remaining = firstPage.slice(1);
      couchService.get.mockReturnValueOnce(of({ results: [ { doc: { _id: '0', _deleted: true } } ], last_seq: '2' }));
      couchService.findAllStream.mockReturnValueOnce(of([ ...remaining, ...lastPage ]));
      load();

      expect(updates.at(-1).newData).toEqual([ ...remaining, ...lastPage ]);
    });

    it('keeps an edit read by an overlapping load that fails', () => {
      const { couchService, updates, load } = setup();
      const [ first, overlapping ] = [ new Subject<any>(), new Subject<any>() ];
      couchService.findAllStream.mockReturnValueOnce(first).mockReturnValueOnce(overlapping);
      load();
      first.next(firstPage);

      const edited = { _id: '0', title: 'edited' };
      couchService.get.mockReturnValueOnce(of({ results: [ { doc: edited } ], last_seq: '2' }));
      load();
      overlapping.error(new Error('offline'));
      first.next(lastPage);

      expect(updates.at(-1).newData).toEqual([ edited, ...firstPage.slice(1), ...lastPage ]);
    });

    it('keeps a complete list complete when an overlapping load fails', () => {
      const { couchService, load } = setup();
      const overlapping = new Subject<any>();
      couchService.findAllStream.mockReturnValueOnce(overlapping);
      load();
      load();
      overlapping.next(firstPage);
      overlapping.error(new Error('offline'));

      load();
      expect(couchService.findAllStream).toHaveBeenCalledTimes(2);
    });

    it('only reads changes once the list is complete, even after a failed refresh', () => {
      const { couchService, updates, load } = setup();
      load();

      couchService.get.mockReturnValueOnce(offline);
      load();
      load();

      expect(couchService.findAllStream).toHaveBeenCalledTimes(1);
      expect(updates.at(-1).newData).toEqual([ ...firstPage, ...lastPage ]);
    });
  });
});

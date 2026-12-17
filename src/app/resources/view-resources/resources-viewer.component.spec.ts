import { Subject, of, throwError } from 'rxjs';

import { CSV_PREVIEW_MAX_BYTES } from '@shared/export/csv.service';

import { ResourcesViewerComponent } from './resources-viewer.component';

describe('ResourcesViewerComponent CSV preview', () => {
  let component: ResourcesViewerComponent;
  let csvService: { loadCsvAttachment: ReturnType<typeof vi.fn> };
  const csvResource = (filename: string, length: number, contentType = 'text/csv', id = 'resource-id') => ({
    _id: id,
    title: 'CSV resource',
    private: false,
    mediaType: 'other',
    _attachments: {
      [filename]: { content_type: contentType, length }
    }
  });

  beforeEach(() => {
    const stateService = {
      configuration: { code: 'planet', parentCode: 'parent', parentDomain: 'parent.example' }
    };
    const couchService = {
      datePlaceholder: {},
      updateDocument: vi.fn(() => of({}))
    };
    csvService = { loadCsvAttachment: vi.fn() };
    component = new ResourcesViewerComponent(
      { bypassSecurityTrustResourceUrl: vi.fn() } as any,
      { snapshot: { data: { parent: false } } } as any,
      stateService as any,
      { get: vi.fn(() => ({ name: 'user' })) } as any,
      couchService as any,
      csvService as any,
      { url: '/resources' } as any,
      { record: vi.fn().mockReturnValue(of(false)) } as any
    );
  });

  it('does not download a CSV that exceeds the preview size limit', () => {
    component.setResource(csvResource('large.csv', CSV_PREVIEW_MAX_BYTES + 1));

    expect(component.mediaType).toBe('csv');
    expect(component.csvPreviewTooLarge).toBe(true);
    expect(csvService.loadCsvAttachment).not.toHaveBeenCalled();
  });

  it('encodes the emitted resource URL and loads CSV files detected by extension', () => {
    csvService.loadCsvAttachment.mockReturnValue(of({
      columns: [ 'Name' ],
      rows: [ { Name: 'Ada' } ],
      truncated: false
    }));
    component.setResource(csvResource('data/scores #1%.csv', 100, 'application/octet-stream', 'doc/with?chars'));

    expect(component.resourceSrc).toContain('doc%2Fwith%3Fchars/data/scores%20%231%25.csv');
    expect(csvService.loadCsvAttachment).toHaveBeenCalledWith('doc/with?chars', 'data/scores #1%.csv', undefined);
    expect(component.csvPreview?.rows).toEqual([ { Name: 'Ada' } ]);
  });

  it('sets the inline error state when loading fails', () => {
    csvService.loadCsvAttachment.mockReturnValue(throwError(new Error('Unable to load')));

    component.setResource(csvResource('scores.csv', 100));

    expect(component.csvLoadError).toBe(true);
  });

  it('ignores stale CSV results after switching resources', () => {
    const firstLoad = new Subject<any>();
    const secondLoad = new Subject<any>();
    csvService.loadCsvAttachment.mockReturnValueOnce(firstLoad).mockReturnValueOnce(secondLoad);

    component.setResource(csvResource('first.csv', 100, 'text/csv', 'first'));
    component.setResource(csvResource('second.csv', 100, 'text/csv', 'second'));
    firstLoad.next({ columns: [ 'Name' ], rows: [ { Name: 'stale' } ], truncated: false });

    expect(component.csvPreview).toBeUndefined();

    secondLoad.next({ columns: [ 'Name' ], rows: [ { Name: 'current' } ], truncated: false });
    expect(component.csvPreview?.rows).toEqual([ { Name: 'current' } ]);
  });

  it('formats the selected attachment size when loading a resource', () => {
    component.setResource({
      _id: 'doc-id',
      title: 'PDF resource',
      private: false,
      mediaType: 'pdf',
      openWhichFile: 'manual.pdf',
      _attachments: {
        'manual.pdf': { content_type: 'application/pdf', length: 2516582 },
        'notes.txt': { content_type: 'text/plain', length: 100000 }
      }
    });

    expect(component.formattedFileSize).toBe('2.4 MB');
  });

  it('clears viewer state when a resource has no attachments', () => {
    component.resourceSrc = 'stale-url';
    component.mediaType = 'pdf';
    component.formattedFileSize = '2.4 MB';

    component.setResource({ _id: 'doc-id', title: 'Empty resource', private: false, _attachments: {} });

    expect(component.resourceSrc).toBe('');
    expect(component.mediaType).toBe('');
    expect(component.formattedFileSize).toBe('');
  });

  it('emits the download filename before the URL, both from the same document', () => {
    const emitted: string[] = [];
    component.downloadFilename.subscribe(filename => emitted.push(`filename:${filename}`));
    component.resourceUrl.subscribe(url => emitted.push(`url:${url}`));

    component.setResource({
      _id: 'doc-id',
      title: 'Game',
      private: false,
      openWhichFile: 'index.html',
      _attachments: {
        'index.html': { content_type: 'text/html', length: 100 },
        'guide.pdf': { content_type: 'application/pdf', length: 200 }
      }
    });

    expect(component.resourceSrc).toContain('doc-id/index.html');
    expect(emitted).toEqual([ 'filename:Game.html', `url:${component.resourceSrc}` ]);
  });

  it('emits an empty download filename when a resource has no attachments', () => {
    const filenames: string[] = [];
    component.downloadFilename.subscribe(filename => filenames.push(filename));

    component.setResource({ _id: 'doc-id', title: 'Empty resource', private: false, _attachments: {} });

    expect(filenames).toEqual([ '' ]);
  });

});

describe('ResourcesViewerComponent resource loading', () => {
  let component: ResourcesViewerComponent;
  let couchGet: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    couchGet = vi.fn();
    component = new ResourcesViewerComponent(
      {} as any,
      { snapshot: { data: { parent: false } } } as any,
      { configuration: {} } as any, {} as any, { get: couchGet } as any, {} as any, {} as any, {} as any
    );
    vi.spyOn(component, 'setResource').mockImplementation(() => {});
  });

  it('fetches only the resource it shows and ignores a stale fetch', () => {
    const firstFetch = new Subject<any>();
    const secondFetch = new Subject<any>();
    couchGet.mockReturnValueOnce(firstFetch).mockReturnValueOnce(secondFetch);

    component.resourceId = 'first';
    component.ngOnChanges();
    component.resourceId = 'second';
    component.ngOnChanges();
    firstFetch.next({ _id: 'first' });

    expect(component.isLoading).toBe(true);
    expect(component.setResource).not.toHaveBeenCalled();

    secondFetch.next({ _id: 'second' });

    expect(couchGet).toHaveBeenLastCalledWith('resources/second', {});
    expect(component.isLoading).toBe(false);
    expect(component.setResource).toHaveBeenCalledWith({ _id: 'second' });
  });

  it('stops loading and flags a resource that cannot be fetched', () => {
    couchGet.mockReturnValue(throwError(new Error('not_found')));

    component.resourceId = 'deleted';
    component.ngOnChanges();

    expect(component.isLoading).toBe(false);
    expect(component.resourceMissing).toBe(true);
    expect(component.setResource).not.toHaveBeenCalled();
  });
});

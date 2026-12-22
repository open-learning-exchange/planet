import * as papa from 'papaparse';
import { of } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { ExportToCsv } from 'export-to-csv/build';

import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';

import { CSV_PREVIEW_MAX_ROWS, CsvService } from './csv.service';

describe('CsvService', () => {
  let service: CsvService;
  let couchService: { get: ReturnType<typeof vi.fn> };
  let dialog: { open: ReturnType<typeof vi.fn> };
  let closeWith: (rows: any[]) => any[] | undefined;

  beforeEach(() => {
    couchService = { get: vi.fn() };
    closeWith = rows => rows;
    dialog = { open: vi.fn((_component, { data }) => ({ afterClosed: () => of(closeWith(data.rows)) })) };
    service = new CsvService(
      couchService as any,
      {} as any,
      {} as any,
      TestBed.inject(MarkdownRenderService),
      dialog as any,
      'en-US'
    );
  });

  it('leaves chats out of a child planet summary and says its voices are partial', () => {
    const group = () => ({ byMonth: [ { date: 1, gender: 'male', count: 1, unique: [] } ] });
    (service as any).reportsService = {
      groupLoginActivities: group, groupDocVisits: group, groupStepCompletion: group, groupChatUsage: group, groupVoicesCreated: group
    };
    const buildSummaryTable = vi.spyOn(service as any, 'buildSummaryTable').mockReturnValue([]);
    vi.spyOn(service as any, 'generate').mockReturnValue(undefined);
    const sectionTitles = (isChildPlanet: boolean) => {
      service.exportSummaryCSV([], [], [], [], [], [], [], 'Village', new Date(), new Date(), isChildPlanet);
      return (buildSummaryTable.mock.lastCall[0] as any[]).map(({ title }) => title);
    };

    expect(sectionTitles(true).slice(-2)).toEqual([ 'Steps Completed', 'Voices Created (without local teams)' ]);
    expect(sectionTitles(false).slice(-2)).toEqual([ 'Chats Created', 'Voices Created' ]);
  });

  const parseCsv = (csv: string) => (service as any).parseCsv(papa, csv);

  it('parses a standard CSV', () => {
    expect(parseCsv('Name,Score\nAda,10\nGrace,12')).toEqual({
      columns: [ 'Name', 'Score' ],
      rows: [
        { Name: 'Ada', Score: '10' },
        { Name: 'Grace', Score: '12' }
      ],
      truncated: false
    });
  });

  it('skips a short exported report title row before the header', () => {
    expect(parseCsv('Report title\nName,Score\nAda,10')).toEqual({
      columns: [ 'Name', 'Score' ],
      rows: [ { Name: 'Ada', Score: '10' } ],
      truncated: false
    });
  });

  it('skips multiple short preamble rows before the header', () => {
    expect(parseCsv('Report title\nGenerated today\nName,Score\nAda,10')).toEqual({
      columns: [ 'Name', 'Score' ],
      rows: [ { Name: 'Ada', Score: '10' } ],
      truncated: false
    });
  });

  it('keeps the first row as the header for ragged CSV data', () => {
    expect(parseCsv('Name,Score\nAda,10,extra')).toEqual({
      columns: [ 'Name', 'Score', 'Column 3' ],
      rows: [ { Name: 'Ada', Score: '10', 'Column 3': 'extra' } ],
      truncated: false
    });
  });

  it('handles empty CSV content', () => {
    expect(parseCsv('')).toEqual({ columns: [], rows: [], truncated: false });
  });

  it('parses a single-column CSV', () => {
    expect(parseCsv('Count\n1\n2')).toEqual({
      columns: [ 'Count' ],
      rows: [
        { Count: '1' },
        { Count: '2' }
      ],
      truncated: false
    });
  });

  it('deduplicates blank and repeated column names', () => {
    expect(parseCsv('Name,Name,\nAda,10,x')).toEqual({
      columns: [ 'Name', 'Name (2)', 'Column 3' ],
      rows: [ { Name: 'Ada', 'Name (2)': '10', 'Column 3': 'x' } ],
      truncated: false
    });
  });

  it('deduplicates generated column names that collide with real headers', () => {
    expect(parseCsv('Name,Name,Name (2)\nAda,10,duplicate')).toEqual({
      columns: [ 'Name', 'Name (2)', 'Name (2) (2)' ],
      rows: [ { Name: 'Ada', 'Name (2)': '10', 'Name (2) (2)': 'duplicate' } ],
      truncated: false
    });
  });

  it('stores a __proto__ header as an own string property', () => {
    const result = parseCsv('__proto__,Name\nsafe,Ada');

    expect(Object.prototype.hasOwnProperty.call(result.rows[0], '__proto__')).toBe(true);
    expect(result.rows[0].__proto__).toBe('safe');
  });

  it('limits the number of materialized preview rows', () => {
    const rowsAtLimit = Array.from({ length: CSV_PREVIEW_MAX_ROWS }, (_, index) => `${index}`);
    const completeResult = parseCsv([ 'Count', ...rowsAtLimit ].join('\n'));
    const truncatedResult = parseCsv([ 'Count', ...rowsAtLimit, 'extra' ].join('\n'));

    expect(completeResult.rows).toHaveLength(CSV_PREVIEW_MAX_ROWS);
    expect(completeResult.truncated).toBe(false);
    expect(truncatedResult.rows).toHaveLength(CSV_PREVIEW_MAX_ROWS);
    expect(truncatedResult.truncated).toBe(true);
  });

  it('encodes CouchDB document and attachment path segments while preserving path separators', async () => {
    couchService.get.mockReturnValue(of('Name\nAda'));

    await service.loadCsvAttachment('doc/with?chars', 'data/scores #1%.csv').toPromise();

    expect(couchService.get).toHaveBeenCalledWith(
      'resources/doc%2Fwith%3Fchars/data/scores%20%231%25.csv',
      { responseType: 'text', domain: undefined }
    );
  });

  describe('exportCSV', () => {
    const exportedRows = (data: any[], markdown?: boolean) => {
      const generate = vi.spyOn(service as any, 'generate').mockImplementation(() => {});
      service.exportCSV({ data, title: 'Report', markdown });
      return generate.mock.calls[0][0];
    };

    it('keeps text literally when the data is not Markdown', () => {
      expect(exportedRows([ { Label: '**Urgent**' }, { Label: '<Q1>' } ], false)).toEqual([ { Label: '**Urgent**' }, { Label: '<Q1>' } ]);
    });
  });

  it('formats a timestamp under a date key but keeps text as given', () => {
    const time = new Date(2026, 6, 1).getTime();

    expect(service.formatValue('date', time)).toBe(new Date(time).toString());
    expect(service.formatValue('date', '1 juil. 2026, 00:00')).toBe('1 juil. 2026, 00:00');
    expect([ 0, undefined ].map(value => service.formatValue('logoutTime', value))).toEqual([ '', '' ]);
  });

  describe('generated CSV', () => {
    afterEach(() => vi.restoreAllMocks());

    const exportedCsv = (run: () => void) => {
      const generateCsv = ExportToCsv.prototype.generateCsv;
      let csv = '';
      vi.spyOn(ExportToCsv.prototype, 'generateCsv').mockImplementation(function(this: ExportToCsv, rows) {
        csv = generateCsv.call(this, rows, true);
      });
      run();
      // export-to-csv ends the title with "\r\n\n", which papaparse can't split on one newline style
      return papa.parse(csv.replace(/\r\n/g, '\n'), { skipEmptyLines: true }).data;
    };

    it('neutralizes cells a spreadsheet would run as formulas', () => {
      const labels = [ '=1+1', '@SUM(A1)', '-2+3', '-500', 'Q1' ];

      const csv = exportedCsv(() => service.exportCSV({ data: labels.map(label => ({ '=Label': label })), title: 'Report' }));

      expect(csv).toEqual([ [ 'Report' ], [ '\'=Label' ], [ '\'=1+1' ], [ '\'@SUM(A1)' ], [ '\'-2+3' ], [ '-500' ], [ 'Q1' ] ]);
    });

    it('keeps each title line and header in one cell', () => {
      const csv = exportedCsv(() => service.exportCSV({
        data: [ { 'Question 1: yes, "no"': 'yes' } ],
        title: 'Intro,=1+1, "Basics"\n=HYPERLINK("x")'
      }));

      expect(csv).toEqual([ [ 'Intro,=1+1, "Basics"' ], [ '\'=HYPERLINK("x")' ], [ 'Question 1: yes, "no"' ], [ 'yes' ] ]);
    });

    it('writes the rows the preview closes with, in their order and under the preview\'s columns', () => {
      closeWith = rows => [ ...rows ].reverse();

      const csv = exportedCsv(() => service.exportCSV({ data: [ { Name: 'Ada', Note: 'x' }, { Name: 'Grace' } ], title: 'Report' }));

      expect(dialog.open.mock.calls[0][1].data).toEqual(expect.objectContaining({ columns: [ 'Name', 'Note' ], sortable: true }));
      expect(csv).toEqual([ [ 'Report' ], [ 'Name', 'Note' ], [ 'Grace', '' ], [ 'Ada', 'x' ] ]);
    });

    it('keeps every row\'s columns, the first row\'s first, and leaves missing values blank', () => {
      const data = [ { user: 'ada', time: 'x' }, { user: 'grace', url: '/a', time: null }, { private: false, user: undefined } ];

      const csv = exportedCsv(() => service.exportCSV({ data, title: 'Report' }));

      expect(dialog.open.mock.calls[0][1].data.columns).toEqual([ 'user', 'time', 'url', 'private' ]);
      expect(csv).toEqual([
        [ 'Report' ], [ 'user', 'time', 'url', 'private' ], [ 'ada', 'x', '', '' ], [ 'grace', '', '/a', '' ], [ '', '', '', 'FALSE' ]
      ]);
    });

    it('opens the preview unsortable when the export asks', () => {
      closeWith = () => undefined;
      service.exportCSV({ data: [ { Name: 'Ada' } ], title: 'Report', sortable: false });

      expect(dialog.open.mock.calls[0][1].data.sortable).toBe(false);
    });

    it('writes nothing when the preview is cancelled', () => {
      closeWith = () => undefined;
      const generateCsv = vi.spyOn(ExportToCsv.prototype, 'generateCsv');

      service.exportCSV({ data: [ { Name: 'Ada' } ], title: 'Report' });

      expect(generateCsv).not.toHaveBeenCalled();
    });
  });

  describe('exportMyPlanet', () => {
    const mapFn = (children: any[], planetName?: string) => children.map(child => ({ ...child, planetName }));

    it('maps one planet\'s children with the name it was given', () => {
      const exportCSV = vi.spyOn(service, 'exportCSV').mockImplementation(() => {});
      const spiedMapFn = vi.fn(mapFn);

      service.exportMyPlanet([ { id: 1 }, { id: 2 } ], 'Community A', spiedMapFn, 'myPlanet Reports');

      expect(spiedMapFn).toHaveBeenCalledWith([ { id: 1 }, { id: 2 } ], 'Community A');
      expect(exportCSV).toHaveBeenCalledWith({
        data: [ { id: 1, planetName: 'Community A' }, { id: 2, planetName: 'Community A' } ],
        title: 'myPlanet Reports'
      });
    });

    it('flattens every planet\'s mapped children when no planet name is given', () => {
      const exportCSV = vi.spyOn(service, 'exportCSV').mockImplementation(() => {});
      const planets = [
        { name: 'Community A', children: [ { id: 1 } ] },
        { name: 'Community B', children: [ { id: 2 }, { id: 3 } ] }
      ];

      service.exportMyPlanet(planets, undefined, mapFn, 'myPlanet Reports');

      expect(exportCSV).toHaveBeenCalledWith({
        data: [
          { id: 1, planetName: 'Community A' },
          { id: 2, planetName: 'Community B' },
          { id: 3, planetName: 'Community B' }
        ],
        title: 'myPlanet Reports'
      });
    });
  });
});

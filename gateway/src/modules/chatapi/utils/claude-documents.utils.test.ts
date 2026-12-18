import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  'upload': vi.fn(),
  'pdfText': vi.fn(),
  'pdfInfo': vi.fn(),
  'streamAttachment': vi.fn()
}));

vi.mock('@anthropic-ai/sdk', () => ({ 'toFile': async () => 'file' }));
vi.mock('fs', () => ({ 'createReadStream': () => 'stream' }));
vi.mock('./db.utils', () => ({ 'streamResourceAttachment': mocks.streamAttachment }));
vi.mock('./text-extraction.utils', () => ({
  'pdfInfo': mocks.pdfInfo,
  'pdfText': mocks.pdfText,
  'withDownloadedPdf': async (open: (signal: AbortSignal) => unknown, use: (path: string, signal: AbortSignal) => unknown) => {
    const signal = new AbortController().signal;
    await open(signal);
    return use('/tmp/document', signal);
  }
}));

let claudePdf: typeof import('./claude-documents.utils').claudePdf;

const client = (apiKey = 'key-1') => ({ apiKey, 'files': { 'upload': mocks.upload } }) as any;
const DAY_MS = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  vi.useFakeTimers();
  ({ claudePdf } = await import('./claude-documents.utils.js'));
  mocks.pdfInfo.mockResolvedValue({ 'pages': 12, 'encrypted': false });
  mocks.upload.mockImplementation(async () => ({ 'id': `file-${mocks.upload.mock.calls.length}` }));
  mocks.pdfText.mockResolvedValue('x'.repeat(3000));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('claudePdf', () => {
  it('uploads a PDF once, set to expire in 30 days, and reuses its file id', async () => {
    const first = await claudePdf(client(), 'resource-1', 'guide.pdf', 'md5-a');
    const second = await claudePdf(client(), 'resource-1', 'guide.pdf', 'md5-a');

    expect(first).toMatchObject({ 'fileId': 'file-1', 'pages': 12, 'tokens': 12 * 1600 + 1000 });
    expect(second.fileId).toEqual('file-1');
    expect(mocks.upload).toHaveBeenCalledOnce();
    expect(mocks.upload.mock.calls[0][0]).toMatchObject({ 'expires_in_seconds': 30 * 24 * 60 * 60 });
    expect(mocks.streamAttachment).toHaveBeenCalledWith('resource-1', 'guide.pdf', expect.any(AbortSignal));
  });

  it('uploads again once the file is within an hour of expiring', async () => {
    await claudePdf(client(), 'resource-1', 'guide.pdf', 'md5-a');
    vi.advanceTimersByTime(30 * DAY_MS - 30 * 60 * 1000);

    const renewed = await claudePdf(client(), 'resource-1', 'guide.pdf', 'md5-a');

    expect(renewed.fileId).toEqual('file-2');
    expect(mocks.upload).toHaveBeenCalledTimes(2);
  });

  it('uploads again for a new attachment version or a new API key, which may be another workspace', async () => {
    await claudePdf(client(), 'resource-1', 'guide.pdf', 'md5-a');
    await claudePdf(client(), 'resource-1', 'guide.pdf', 'md5-b');
    await claudePdf(client('key-2'), 'resource-1', 'guide.pdf', 'md5-b');

    expect(mocks.upload).toHaveBeenCalledTimes(3);
  });

  it.each([
    { 'label': 'an encrypted PDF', 'info': { 'pages': 12, 'encrypted': true } },
    { 'label': 'a PDF over the page cap', 'info': { 'pages': 101, 'encrypted': false } },
    { 'label': 'a PDF over the token budget', 'info': { 'pages': 62, 'encrypted': false } }
  ])('does not upload $label, and remembers its page count', async ({ info }) => {
    mocks.pdfInfo.mockResolvedValue(info);

    const first = await claudePdf(client(), 'resource-1', 'book.pdf', 'md5-a');
    await claudePdf(client(), 'resource-1', 'book.pdf', 'md5-a');

    expect(first).toMatchObject({ 'fileId': null, 'pages': info.pages });
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.pdfInfo).toHaveBeenCalledOnce();
  });

  it('tries a failed upload again next turn', async () => {
    mocks.upload.mockRejectedValueOnce(new Error('503'));

    await expect(claudePdf(client(), 'resource-1', 'guide.pdf', 'md5-a')).rejects.toThrow('503');
    await expect(claudePdf(client(), 'resource-1', 'guide.pdf', 'md5-a')).resolves.toMatchObject({ 'fileId': 'file-2' });
  });
});

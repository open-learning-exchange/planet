import { execFile } from 'child_process';
import { createWriteStream } from 'fs';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { pipeline } from 'stream/promises';
import { promisify } from 'util';

const EXTRACTION_TIMEOUT_MS = 60000;
// Reaches the 60,000-character cap even on slides with little text a page
const LAST_PAGE = 100;
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

const execFileAsync = promisify(execFile);

// Poppler parses uploaded files, so it doesn't inherit the CouchDB credentials
const runPoppler = (command: string, args: string[], signal: AbortSignal) =>
  execFileAsync(command, args, { signal, 'maxBuffer': MAX_OUTPUT_BYTES, 'env': { 'PATH': process.env.PATH } });

export async function withDownloadedPdf<T>(
  openSource: (signal: AbortSignal) => Promise<NodeJS.ReadableStream>,
  use: (filePath: string, signal: AbortSignal) => Promise<T>,
  timeoutMs = EXTRACTION_TIMEOUT_MS
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'chatapi-'));
  const filePath = join(directory, 'document');
  // A download that stalls would otherwise wait for undici's 5-minute body timeout
  const deadline = AbortSignal.timeout(timeoutMs);
  try {
    await pipeline(await openSource(deadline), createWriteStream(filePath), { 'signal': deadline });
    return await use(filePath, deadline);
  } finally {
    await rm(directory, { 'recursive': true, 'force': true });
  }
}

export async function pdfText(filePath: string, signal: AbortSignal): Promise<string> {
  const { stdout } = await runPoppler('pdftotext', [ '-q', '-raw', '-enc', 'UTF-8', '-l', String(LAST_PAGE), filePath, '-' ], signal);
  // Google Docs exports pad words with zero-width spaces, which \s doesn't match
  return stdout.replace(/[\s\u200B]+/g, ' ').trim();
}

export function extractPdfText(
  openSource: (signal: AbortSignal) => Promise<NodeJS.ReadableStream>,
  timeoutMs = EXTRACTION_TIMEOUT_MS
): Promise<string> {
  return withDownloadedPdf(openSource, pdfText, timeoutMs);
}

export async function pdfInfo(filePath: string, signal: AbortSignal): Promise<{ pages: number; encrypted: boolean }> {
  const { stdout } = await runPoppler('pdfinfo', [ filePath ], signal);
  return {
    'pages': Number(/^Pages:\s+(\d+)/m.exec(stdout)?.[1]),
    'encrypted': /^Encrypted:\s+yes/m.test(stdout)
  };
}

import { MAX_INPUT_LENGTH } from '@/features/analysis/engine';

export const OCR_LANGUAGES = [
  { value: 'eng+tur', label: 'English and Turkish' },
  { value: 'eng', label: 'English' },
  { value: 'tur', label: 'Turkish' },
] as const;

export type OcrLanguage = (typeof OCR_LANGUAGES)[number]['value'];

export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 25_000_000;
/** Below this average confidence the text is likely to contain mistakes the user should look at. */
export const LOW_CONFIDENCE = 70;

export type OcrErrorCode = 'unsupported_type' | 'too_large' | 'too_many_pixels' | 'unreadable' | 'no_text' | 'failed';

export class OcrError extends Error {
  code: OcrErrorCode;

  constructor(code: OcrErrorCode, message: string) {
    super(message);
    this.name = 'OcrError';
    this.code = code;
  }
}

export interface OcrProgress {
  /** "loading" covers the one-time download of the recognition files; "reading" is the actual recognition. */
  stage: 'loading' | 'reading';
  /** 0 to 1 while reading; loading steps are not measurable, so it stays 0. */
  progress: number;
}

export interface OcrResult {
  text: string;
  /** Average recognition confidence, 0 to 100. */
  confidence: number;
  /** True when the text was cut to fit the analysis limit. */
  clipped: boolean;
}

export interface OcrOptions {
  language?: OcrLanguage;
  signal?: AbortSignal;
  onProgress?: (progress: OcrProgress) => void;
}

/** Everything is served from this site's own origin; see scripts/copy-ocr-assets.mjs. */
function assetPath(path: string) {
  return `${import.meta.env.BASE_URL}ocr/${path}`;
}

export async function validateImage(file: File): Promise<void> {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    throw new OcrError('unsupported_type', 'Choose a PNG, JPEG or WebP image.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new OcrError('too_large', `That image is larger than ${String(MAX_IMAGE_BYTES / 1024 / 1024)} MB.`);
  }
  // Decoding doubles as a check that the file really is an image, and gives the size without reading text.
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new OcrError('unreadable', 'That file could not be opened as an image.');
    }
    const pixels = bitmap.width * bitmap.height;
    bitmap.close();
    if (pixels > MAX_IMAGE_PIXELS) {
      throw new OcrError('too_many_pixels', 'That image is too large to read. Try a smaller screenshot.');
    }
  }
}

/** Tidies recognition output: one line ending, no trailing spaces, no runs of blank lines, no control characters. */
export function cleanOcrText(raw: string): { text: string; clipped: boolean } {
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned.length > MAX_INPUT_LENGTH
    ? { text: cleaned.slice(0, MAX_INPUT_LENGTH).trimEnd(), clipped: true }
    : { text: cleaned, clipped: false };
}

function abortError() {
  return new DOMException('Text recognition was cancelled.', 'AbortError');
}

/** Rejects as soon as the signal aborts, even if the promise it races never settles (a terminated worker). */
function raceAbort<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      reject(abortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', onAbort);
    });
  });
}

/**
 * Reads the text in an image entirely on this device. The recognition library is loaded on first use, so it adds
 * nothing to the main bundle. Nothing is uploaded: the worker, WebAssembly core and language data all come from
 * this site's own origin, which the Content-Security-Policy enforces (connect-src 'self').
 */
export async function extractTextFromImage(file: File, options: OcrOptions = {}): Promise<OcrResult> {
  const { language = 'eng+tur', signal, onProgress } = options;
  await validateImage(file);
  if (signal?.aborted) throw abortError();

  onProgress?.({ stage: 'loading', progress: 0 });
  let worker: { terminate: () => Promise<unknown> } | undefined;
  try {
    const run = async (): Promise<OcrResult> => {
      const { createWorker } = await import('tesseract.js');
      const created = await createWorker(language, 1, {
        workerPath: assetPath('worker.min.js'),
        corePath: assetPath('core'),
        langPath: assetPath('lang'),
        // A same-origin file instead of a blob: URL, so the CSP can stay at worker-src 'self'.
        workerBlobURL: false,
        logger: (message) => {
          if (message.status === 'recognizing text') onProgress?.({ stage: 'reading', progress: message.progress });
        },
      });
      worker = created;
      if (signal?.aborted) {
        // Cancelled while the reader was starting: the caller already stopped waiting, so clean up here.
        void created.terminate().catch(() => undefined);
        throw abortError();
      }
      onProgress?.({ stage: 'reading', progress: 0 });
      const { data } = await created.recognize(file);
      const { text, clipped } = cleanOcrText(data.text);
      if (text.length === 0)
        throw new OcrError('no_text', 'No text was found in that image. Try a sharper screenshot.');
      return { text, confidence: Math.round(data.confidence), clipped };
    };
    return await raceAbort(run(), signal);
  } catch (error) {
    if (error instanceof OcrError || (error instanceof DOMException && error.name === 'AbortError')) throw error;
    throw new OcrError('failed', 'Text recognition failed. Try again, or paste the text instead.');
  } finally {
    // Frees the worker's memory (tens of megabytes) whether recognition finished, failed or was cancelled.
    void worker?.terminate().catch(() => undefined);
  }
}

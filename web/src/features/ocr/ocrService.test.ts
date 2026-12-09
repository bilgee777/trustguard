import { MAX_INPUT_LENGTH } from '@/features/analysis/engine';
import {
  cleanOcrText,
  extractTextFromImage,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_PIXELS,
  OcrError,
  validateImage,
} from './ocrService';

const { createWorker } = vi.hoisted(() => ({ createWorker: vi.fn() }));
vi.mock('tesseract.js', () => ({ createWorker }));

type Logger = (message: { status: string; progress: number }) => void;

interface FakeWorker {
  recognize: ReturnType<typeof vi.fn>;
  terminate: ReturnType<typeof vi.fn>;
}

function fakeWorker(text = 'Hello from the image', confidence = 91): FakeWorker {
  return {
    recognize: vi.fn(() => Promise.resolve({ data: { text, confidence } })),
    terminate: vi.fn(() => Promise.resolve()),
  };
}

const png = () => new File(['x'], 'shot.png', { type: 'image/png' });

describe('validateImage', () => {
  it.each(['image/png', 'image/jpeg', 'image/webp'])('accepts %s', async (type) => {
    await expect(validateImage(new File(['x'], 'a', { type }))).resolves.toBeUndefined();
  });

  it.each(['image/svg+xml', 'image/gif', 'application/pdf', 'text/html', ''])('rejects %j', async (type) => {
    await expect(validateImage(new File(['x'], 'a', { type }))).rejects.toMatchObject({ code: 'unsupported_type' });
  });

  it('rejects files over the size limit', async () => {
    const big = new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], 'big.png', { type: 'image/png' });
    await expect(validateImage(big)).rejects.toMatchObject({ code: 'too_large' });
  });

  describe('decoding', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('rejects a file that is not really an image', async () => {
      vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('bad image')));
      await expect(validateImage(png())).rejects.toMatchObject({ code: 'unreadable' });
    });

    it('rejects images with too many pixels, and releases the bitmap', async () => {
      const close = vi.fn();
      vi.stubGlobal('createImageBitmap', () =>
        Promise.resolve({ width: 6000, height: MAX_IMAGE_PIXELS / 6000 + 1, close }),
      );
      await expect(validateImage(png())).rejects.toMatchObject({ code: 'too_many_pixels' });
      expect(close).toHaveBeenCalled();
    });

    it('accepts a normal screenshot', async () => {
      vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 1170, height: 2532, close: vi.fn() }));
      await expect(validateImage(png())).resolves.toBeUndefined();
    });
  });
});

describe('cleanOcrText', () => {
  it('normalizes line endings and trims blank space', () => {
    expect(cleanOcrText('  Line one  \r\n\r\n\r\n\r\nLine two\t\n  ').text).toBe('Line one\n\nLine two');
  });

  it('removes control characters but keeps normal and Turkish text', () => {
    expect(cleanOcrText('Dikkat\u0000: hesabınız\u001b kapatıldı').text).toBe('Dikkat: hesabınız kapatıldı');
  });

  it('cuts text that exceeds the analysis limit and says so', () => {
    const result = cleanOcrText('a'.repeat(MAX_INPUT_LENGTH + 500));
    expect(result.text).toHaveLength(MAX_INPUT_LENGTH);
    expect(result.clipped).toBe(true);
    expect(cleanOcrText('short').clipped).toBe(false);
  });
});

describe('extractTextFromImage', () => {
  beforeEach(() => {
    createWorker.mockReset();
  });

  it('returns the recognized text and confidence', async () => {
    const worker = fakeWorker('  URGENT: verify your account \n\n\n\n now  ', 88.4);
    createWorker.mockResolvedValue(worker);

    const result = await extractTextFromImage(png());

    expect(result).toEqual({ text: 'URGENT: verify your account\n\n now', confidence: 88, clipped: false });
  });

  it('loads everything from this site, never from a CDN', async () => {
    createWorker.mockResolvedValue(fakeWorker());

    await extractTextFromImage(png(), { language: 'tur' });

    const [language, , options] = createWorker.mock.calls[0] as [string, number, Record<string, unknown>];
    expect(language).toBe('tur');
    for (const key of ['workerPath', 'corePath', 'langPath']) {
      expect(options[key]).toMatch(/^\/ocr\//);
      expect(options[key]).not.toMatch(/https?:|\/\//);
    }
    expect(options['workerBlobURL']).toBe(false);
  });

  it('hands the file straight to the recognizer, without uploading it anywhere', async () => {
    const worker = fakeWorker();
    createWorker.mockResolvedValue(worker);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const file = png();

    await extractTextFromImage(file);

    expect(worker.recognize).toHaveBeenCalledWith(file);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports progress while reading', async () => {
    createWorker.mockImplementation((_l: string, _o: number, options: { logger: Logger }) => {
      options.logger({ status: 'loading language traineddata', progress: 1 });
      options.logger({ status: 'recognizing text', progress: 0.5 });
      return Promise.resolve(fakeWorker());
    });
    const onProgress = vi.fn();

    await extractTextFromImage(png(), { onProgress });

    expect(onProgress).toHaveBeenCalledWith({ stage: 'loading', progress: 0 });
    expect(onProgress).toHaveBeenCalledWith({ stage: 'reading', progress: 0.5 });
  });

  it('terminates the worker after success', async () => {
    const worker = fakeWorker();
    createWorker.mockResolvedValue(worker);
    await extractTextFromImage(png());
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('says so when the image has no text, and still frees the worker', async () => {
    const worker = fakeWorker('   \n  ');
    createWorker.mockResolvedValue(worker);

    await expect(extractTextFromImage(png())).rejects.toMatchObject({ code: 'no_text' });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('turns library failures into a generic message without leaking internals', async () => {
    const worker = fakeWorker();
    worker.recognize.mockRejectedValue(new Error('wasm trap at 0xdeadbeef'));
    createWorker.mockResolvedValue(worker);

    const error = await extractTextFromImage(png()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(OcrError);
    expect(error).toMatchObject({ code: 'failed' });
    expect((error as Error).message).not.toContain('wasm');
    expect(worker.terminate).toHaveBeenCalled();
  });

  it('fails cleanly when the reader cannot even start', async () => {
    createWorker.mockRejectedValue(new Error('network down'));
    await expect(extractTextFromImage(png())).rejects.toMatchObject({ code: 'failed' });
  });

  it('validates before loading the reader', async () => {
    await expect(extractTextFromImage(new File(['x'], 'a.gif', { type: 'image/gif' }))).rejects.toMatchObject({
      code: 'unsupported_type',
    });
    expect(createWorker).not.toHaveBeenCalled();
  });

  describe('cancelling', () => {
    it('stops at once even if the recognizer never answers, and frees the worker', async () => {
      const worker = fakeWorker();
      worker.recognize.mockReturnValue(new Promise(() => undefined));
      createWorker.mockResolvedValue(worker);
      const controller = new AbortController();

      const pending = extractTextFromImage(png(), { signal: controller.signal });
      await vi.waitFor(() => {
        expect(worker.recognize).toHaveBeenCalled();
      });
      controller.abort();

      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      expect(worker.terminate).toHaveBeenCalled();
    });

    it('frees a worker that finished starting after the user cancelled', async () => {
      const worker = fakeWorker();
      let finishStarting: (value: FakeWorker) => void = () => undefined;
      createWorker.mockImplementation(
        () =>
          new Promise<FakeWorker>((resolve) => {
            finishStarting = resolve;
          }),
      );
      const controller = new AbortController();

      const pending = extractTextFromImage(png(), { signal: controller.signal });
      await vi.waitFor(() => {
        expect(createWorker).toHaveBeenCalled();
      });
      controller.abort();
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });

      finishStarting(worker);
      await vi.waitFor(() => {
        expect(worker.terminate).toHaveBeenCalled();
      });
      expect(worker.recognize).not.toHaveBeenCalled();
    });

    it('does nothing if already cancelled', async () => {
      const controller = new AbortController();
      controller.abort();
      await expect(extractTextFromImage(png(), { signal: controller.signal })).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(createWorker).not.toHaveBeenCalled();
    });
  });
});

import { useId, useRef } from 'react';
import { ImageUp, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import {
  ACCEPTED_IMAGE_TYPES,
  LOW_CONFIDENCE,
  OCR_LANGUAGES,
  OcrError,
  type OcrLanguage,
  type OcrProgress,
  type OcrResult,
} from './ocrService';

interface ScreenshotImportProps {
  language: OcrLanguage;
  onLanguageChange: (language: OcrLanguage) => void;
  onFile: (file: File) => void;
  onCancel: () => void;
  pending: boolean;
  progress: OcrProgress | null;
  result: OcrResult | undefined;
  error: Error | null;
}

/** Lets the user fill the text box from a screenshot. The reading happens on this device. */
export function ScreenshotImport({
  language,
  onLanguageChange,
  onFile,
  onCancel,
  pending,
  progress,
  result,
  error,
}: ScreenshotImportProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const languageId = useId();

  const status = !progress
    ? 'Preparing…'
    : progress.stage === 'reading' && progress.progress > 0
      ? `Reading text… ${String(Math.round(progress.progress * 100))}%`
      : 'Loading the reader (first use only)…';

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES.join(',')}
          aria-label="Screenshot file"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onFile(file);
          }}
        />
        <Button
          variant="secondary"
          disabled={pending}
          icon={<ImageUp className="size-4" aria-hidden="true" />}
          onClick={() => inputRef.current?.click()}
        >
          Read text from a screenshot
        </Button>
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <label htmlFor={languageId}>Language</label>
          <select
            id={languageId}
            value={language}
            disabled={pending}
            onChange={(event) => {
              onLanguageChange(event.target.value as OcrLanguage);
            }}
            className="h-8 rounded-lg bg-surface px-2 text-[13px] text-text ring-1 ring-line focus:ring-2 focus:ring-accent focus:outline-none"
          >
            {OCR_LANGUAGES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <p className="text-xs text-faint">
        The image is read on your device and is never uploaded. PNG, JPEG or WebP, up to 8 MB. You can also paste a
        screenshot into the text box.
      </p>

      <div role="status" aria-live="polite" className="text-[13px]">
        {pending && (
          <span className="flex flex-wrap items-center gap-3 text-muted">
            <span className="inline-flex items-center gap-2">
              <Spinner /> {status}
            </span>
            <Button variant="ghost" size="sm" icon={<X className="size-3.5" aria-hidden="true" />} onClick={onCancel}>
              Cancel
            </Button>
          </span>
        )}
        {!pending && result && (
          <span className="block text-muted">
            Text added from the image. Recognition can misread characters, so check it before analyzing.
            {result.confidence < LOW_CONFIDENCE && (
              <strong className="mt-1 block font-medium text-moderate">
                This image was hard to read (confidence {String(result.confidence)}%). Look at the text carefully.
              </strong>
            )}
            {result.clipped && (
              <strong className="mt-1 block font-medium text-moderate">
                The text was longer than the limit and was cut.
              </strong>
            )}
          </span>
        )}
      </div>
      {!pending && error && !(error instanceof DOMException) && (
        <p role="alert" className="text-sm text-critical">
          {error instanceof OcrError ? error.message : 'Text recognition failed. Try again, or paste the text instead.'}
        </p>
      )}
    </div>
  );
}

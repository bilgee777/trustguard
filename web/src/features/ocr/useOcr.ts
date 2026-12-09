import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { extractTextFromImage, type OcrLanguage, type OcrProgress, type OcrResult } from './ocrService';

/** Runs text recognition on an image, with progress and a way to cancel. */
export function useOcr() {
  const controller = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<OcrProgress | null>(null);

  const mutation = useMutation<OcrResult, Error, { file: File; language: OcrLanguage }>({
    mutationFn: ({ file, language }) => {
      controller.current = new AbortController();
      return extractTextFromImage(file, { language, signal: controller.current.signal, onProgress: setProgress });
    },
    onSettled: () => {
      setProgress(null);
      controller.current = null;
    },
  });

  return {
    run: mutation.mutate,
    cancel: () => {
      controller.current?.abort();
    },
    reset: mutation.reset,
    isPending: mutation.isPending,
    result: mutation.data,
    error: mutation.error,
    progress,
  };
}

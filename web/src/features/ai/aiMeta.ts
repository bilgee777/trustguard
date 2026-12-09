import { ApiError } from '@/lib/api/client';
import type { AiVerdict } from '@/lib/api/types';

type Tone = 'critical' | 'high' | 'low' | 'neutral';

export const VERDICTS: Record<AiVerdict, { label: string; tone: Tone }> = {
  likely_scam: { label: 'Likely a scam', tone: 'critical' },
  suspicious: { label: 'Suspicious', tone: 'high' },
  likely_legitimate: { label: 'Likely legitimate', tone: 'low' },
  unclear: { label: 'Unclear', tone: 'neutral' },
};

export function describeAiError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'rate_limited') return 'You have used your AI reviews for this hour. Try again later.';
    if (error.status === 401) return 'Your session ended. Sign in again to ask for an AI review.';
    if (error.code.startsWith('ai_')) return error.message;
  }
  return 'The AI review could not be completed. Your analysis above is not affected.';
}

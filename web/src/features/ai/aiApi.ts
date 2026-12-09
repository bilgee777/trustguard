import { get, post } from '@/lib/api/client';
import type { AiReviewResponse } from '@/lib/api/types';
import type { ContentType } from '@/features/analysis/engine';

export const getAiStatus = () => get<{ available: boolean }>('/api/ai/status');

export const requestAiReview = (request: { contentType: ContentType; text: string }) =>
  post<AiReviewResponse>('/api/analyses/review', request);

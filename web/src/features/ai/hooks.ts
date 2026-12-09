import { useMutation, useQuery } from '@tanstack/react-query';
import { getAiStatus, requestAiReview } from './aiApi';

/** Whether the server has an AI provider configured. When the API is unreachable this simply reads as unavailable. */
export function useAiStatus() {
  return useQuery({ queryKey: ['ai', 'status'], queryFn: getAiStatus, staleTime: 10 * 60_000, retry: false });
}

export function useAiReview() {
  return useMutation({ mutationFn: requestAiReview });
}

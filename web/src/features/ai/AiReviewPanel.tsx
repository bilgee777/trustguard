import { Link, useLocation } from 'react-router';
import { Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { Spinner } from '@/components/ui/Spinner';
import { useUser } from '@/features/auth/session';
import type { AnalysisResult } from '@/features/analysis/engine';
import { describeAiError, VERDICTS } from './aiMeta';
import { useAiReview, useAiStatus } from './hooks';

/**
 * An optional second opinion. It is shown separately and labelled, it never changes the score, and it only runs
 * when the user clicks: nothing is sent to an AI service automatically.
 */
export function AiReviewPanel({ result }: { result: AnalysisResult }) {
  const user = useUser();
  const status = useAiStatus();
  const review = useAiReview();
  const location = useLocation();

  const badge = (
    <Badge icon={<Sparkles className="size-3" aria-hidden="true" />}>
      {review.data ? 'AI second opinion' : status.data?.available ? 'Optional' : 'Not enabled'}
    </Badge>
  );

  let body;
  if (result.source === 'demo') {
    body = (
      <Note>This is a fictional sample, so AI review is not offered for it. Analyze your own message to try it.</Note>
    );
  } else if (status.isPending) {
    body = (
      <p className="flex items-center gap-2 text-[13px] text-muted">
        <Spinner /> Checking whether AI review is available…
      </p>
    );
  } else if (status.data?.available !== true) {
    body = (
      <Note>
        AI review is not enabled on this server, so no summary is shown. Everything on this page comes from the rule
        engine, and every point can be traced to a rule above.
      </Note>
    );
  } else if (!user) {
    body = (
      <Note>
        <Link
          to="/login"
          state={{ from: `${location.pathname}${location.search}` }}
          className="font-medium text-accent hover:text-accent-strong"
        >
          Sign in
        </Link>{' '}
        to ask an AI for a second opinion on this message.
      </Note>
    );
  } else if (review.data) {
    const { review: answer, sentText } = review.data;
    const verdict = VERDICTS[answer.verdict];
    body = (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={verdict.tone}>{verdict.label}</Badge>
        </div>
        <p className="text-[14px] leading-relaxed text-text">{answer.summary}</p>
        {answer.additionalSigns.length > 0 && (
          <div>
            <h3 className="text-[13px] font-semibold text-text">Other signs the AI noticed</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] text-muted">
              {answer.additionalSigns.map((sign) => (
                <li key={sign}>{sign}</li>
              ))}
            </ul>
          </div>
        )}
        {answer.advice && <p className="text-[13px] text-text">{answer.advice}</p>}
        <p className="text-xs text-faint">
          A second opinion from an AI service. It can be wrong, and it does not change the score above.
        </p>
        <details className="text-[13px] text-muted">
          <summary className="cursor-pointer font-medium text-text">What was sent to the AI</summary>
          <p className="mt-2">The message with personal data masked. Nothing was stored.</p>
          <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-surface-2 p-3 text-xs break-words whitespace-pre-wrap">
            {sentText}
          </pre>
        </details>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-[13px] leading-relaxed text-muted">
          Clicking the button sends a copy of this message to the AI service configured on this server. Personal data
          (emails, phone and card numbers, codes) is masked on the server first, and nothing is saved.
        </p>
        <div>
          <Button
            variant="secondary"
            disabled={review.isPending}
            icon={review.isPending ? <Spinner /> : <Sparkles className="size-4" aria-hidden="true" />}
            onClick={() => {
              review.mutate({ contentType: result.contentType, text: result.text });
            }}
          >
            {review.isPending ? 'Asking the AI…' : 'Ask for an AI second opinion'}
          </Button>
        </div>
        {review.isError && (
          <p role="alert" className="text-[13px] text-critical">
            {describeAiError(review.error)}
          </p>
        )}
      </div>
    );
  }

  return (
    <Panel title="AI second opinion" actions={badge}>
      <div aria-live="polite">{body}</div>
    </Panel>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] leading-relaxed text-muted">{children}</p>;
}

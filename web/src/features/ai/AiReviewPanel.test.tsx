import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { analyze } from '@/features/analysis/engine';
import { USER } from '@/test/fixtures';
import { json, mockApi, problem } from '@/test/mockApi';
import { renderAt } from '@/test/renderWithProviders';
import { AiReviewPanel } from './AiReviewPanel';

const TEXT = 'URGENT: verify your account at http://paypa1-login.top now. Call me: ayse.demir@example.com';
const RESULT = analyze({ contentType: 'sms', text: TEXT });

const signedIn = json({ user: USER, canRefresh: false });
const signedOut = json({ user: null, canRefresh: false });
const enabled = json({ available: true });

const ANSWER = {
  review: {
    verdict: 'likely_scam',
    summary: 'It imitates PayPal and pushes you to sign in.',
    additionalSigns: ['Misspelled brand in the link'],
    advice: 'Do not open the link.',
  },
  sentText: 'URGENT: verify your account at http://paypa1-login.top now. Call me: redacted@example.com',
};

function renderPanel(result = RESULT) {
  document.cookie = 'tg_csrf=abc; path=/';
  return renderAt(<AiReviewPanel result={result} />);
}

describe('AiReviewPanel', () => {
  it('says plainly that AI review is not enabled when the server has no provider', async () => {
    mockApi({ 'GET /api/auth/session': signedIn, 'GET /api/ai/status': json({ available: false }) });
    renderPanel();
    expect(await screen.findByText(/not enabled on this server/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /AI second opinion/ })).not.toBeInTheDocument();
  });

  it('says the same when the API cannot be reached', async () => {
    mockApi({
      'GET /api/auth/session': signedOut,
      'GET /api/ai/status': () => {
        throw new TypeError('fetch failed');
      },
    });
    renderPanel();
    expect(await screen.findByText(/not enabled on this server/)).toBeInTheDocument();
  });

  it('asks visitors to sign in instead of offering the button', async () => {
    mockApi({ 'GET /api/auth/session': signedOut, 'GET /api/ai/status': enabled });
    renderPanel();
    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('button', { name: /AI second opinion/ })).not.toBeInTheDocument();
  });

  it('does not offer review for demo samples', async () => {
    mockApi({ 'GET /api/auth/session': signedIn, 'GET /api/ai/status': enabled });
    renderPanel(analyze({ contentType: 'sms', text: TEXT }, { source: 'demo', demoScenarioId: 'fake-bank-sms' }));
    expect(await screen.findByText(/fictional sample/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /AI second opinion/ })).not.toBeInTheDocument();
  });

  it('explains what will be sent, and sends nothing until the button is clicked', async () => {
    const { count } = mockApi({ 'GET /api/auth/session': signedIn, 'GET /api/ai/status': enabled });
    renderPanel();

    expect(await screen.findByRole('button', { name: 'Ask for an AI second opinion' })).toBeInTheDocument();
    expect(screen.getByText(/masked on the server first/)).toBeInTheDocument();
    expect(count('POST /api/analyses/review')).toBe(0);
  });

  it('sends the message on click and shows the answer as a labelled second opinion', async () => {
    const { last } = mockApi({
      'GET /api/auth/session': signedIn,
      'GET /api/ai/status': enabled,
      'POST /api/analyses/review': json(ANSWER),
    });
    renderPanel();

    await userEvent.click(await screen.findByRole('button', { name: 'Ask for an AI second opinion' }));

    expect(await screen.findByText('Likely a scam')).toBeInTheDocument();
    expect(screen.getByText('It imitates PayPal and pushes you to sign in.')).toBeInTheDocument();
    expect(screen.getByText('Misspelled brand in the link')).toBeInTheDocument();
    expect(screen.getByText('Do not open the link.')).toBeInTheDocument();
    expect(screen.getByText(/does not change the score above/)).toBeInTheDocument();
    expect(last('POST /api/analyses/review')?.body).toEqual({ contentType: 'sms', text: RESULT.text });
  });

  it('lets the user see exactly what was sent', async () => {
    mockApi({
      'GET /api/auth/session': signedIn,
      'GET /api/ai/status': enabled,
      'POST /api/analyses/review': json(ANSWER),
    });
    renderPanel();
    await userEvent.click(await screen.findByRole('button', { name: 'Ask for an AI second opinion' }));
    await userEvent.click(await screen.findByText('What was sent to the AI'));

    expect(screen.getByText(ANSWER.sentText)).toBeInTheDocument();
    expect(screen.queryByText(/ayse\.demir/)).not.toBeInTheDocument();
  });

  it('renders the answer as text, never as markup', async () => {
    const hostile = {
      review: {
        verdict: 'unclear',
        summary: '<img src=x onerror=alert(1)> <b>bold</b>',
        additionalSigns: [],
        advice: '',
      },
      sentText: '<script>alert(1)</script>',
    };
    mockApi({
      'GET /api/auth/session': signedIn,
      'GET /api/ai/status': enabled,
      'POST /api/analyses/review': json(hostile),
    });
    const { container } = renderPanel();
    await userEvent.click(await screen.findByRole('button', { name: 'Ask for an AI second opinion' }));

    expect(await screen.findByText('<img src=x onerror=alert(1)> <b>bold</b>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
  });

  it('disables the button while the request runs', async () => {
    let release: () => void = () => undefined;
    mockApi({
      'GET /api/auth/session': signedIn,
      'GET /api/ai/status': enabled,
      'POST /api/analyses/review': () =>
        new Promise<Response>((resolve) => {
          release = () => {
            resolve(json(ANSWER));
          };
        }),
    });
    renderPanel();
    await userEvent.click(await screen.findByRole('button', { name: 'Ask for an AI second opinion' }));

    expect(await screen.findByRole('button', { name: 'Asking the AI…' })).toBeDisabled();
    release();
    expect(await screen.findByText('Likely a scam')).toBeInTheDocument();
  });

  it.each([
    [
      problem(502, 'ai_failed', 'The AI service could not complete the review.'),
      'The AI service could not complete the review.',
    ],
    [
      problem(429, 'rate_limited', 'Too many requests'),
      'You have used your AI reviews for this hour. Try again later.',
    ],
    [
      problem(500, 'internal_error', 'Boom'),
      'The AI review could not be completed. Your analysis above is not affected.',
    ],
  ])('shows a calm, specific error and lets the user retry', async (failure, message) => {
    mockApi({
      'GET /api/auth/session': signedIn,
      'GET /api/ai/status': enabled,
      'POST /api/analyses/review': failure,
    });
    renderPanel();

    await userEvent.click(await screen.findByRole('button', { name: 'Ask for an AI second opinion' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Ask for an AI second opinion' })).toBeEnabled();
  });
});

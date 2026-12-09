import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as OcrModule from '@/features/ocr/ocrService';
import { OcrError } from '@/features/ocr/ocrService';
import { renderAt } from '@/test/renderWithProviders';
import { AnalyzerForm } from './AnalyzerForm';

const { extract } = vi.hoisted(() => ({ extract: vi.fn() }));
vi.mock('@/features/ocr/ocrService', async (importOriginal) => ({
  ...(await importOriginal<typeof OcrModule>()),
  extractTextFromImage: extract,
}));

const shot = () => new File(['x'], 'shot.png', { type: 'image/png' });
const textbox = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Content to analyze' });
const fileInput = () => screen.getByLabelText('Screenshot file');

function ok(text = 'Your parcel is held. Pay the fee at http://post-fee.top', extra = {}) {
  extract.mockResolvedValue({ text, confidence: 92, clipped: false, ...extra });
}

describe('AnalyzerForm screenshot import', () => {
  beforeEach(() => {
    extract.mockReset();
  });

  it('promises the image stays on the device', () => {
    renderAt(<AnalyzerForm />);
    expect(screen.getByText(/never uploaded/)).toBeInTheDocument();
  });

  it('puts the recognized text in the box for the user to review, without analyzing it', async () => {
    ok();
    renderAt(<AnalyzerForm />);

    await userEvent.upload(fileInput(), shot());

    expect(await screen.findByText(/Text added from the image/)).toBeInTheDocument();
    expect(textbox().value).toBe('Your parcel is held. Pay the fee at http://post-fee.top');
    expect(screen.getByRole('button', { name: 'Analyze' })).toBeEnabled();
  });

  it('adds to existing text instead of replacing it', async () => {
    ok('From the image');
    renderAt(<AnalyzerForm />);
    await userEvent.type(textbox(), 'My own note');

    await userEvent.upload(fileInput(), shot());

    await screen.findByText(/Text added from the image/);
    expect(textbox().value).toBe('My own note\n\nFrom the image');
  });

  it('uses the chosen language', async () => {
    ok();
    renderAt(<AnalyzerForm />);

    await userEvent.selectOptions(screen.getByLabelText('Language'), 'tur');
    await userEvent.upload(fileInput(), shot());

    await screen.findByText(/Text added from the image/);
    expect(extract).toHaveBeenCalledWith(expect.any(File), expect.objectContaining({ language: 'tur' }));
  });

  it('warns when the image was hard to read', async () => {
    ok('blurry text', { confidence: 41 });
    renderAt(<AnalyzerForm />);
    await userEvent.upload(fileInput(), shot());
    expect(await screen.findByText(/hard to read \(confidence 41%\)/)).toBeInTheDocument();
  });

  it('says when the text was cut to the limit', async () => {
    ok('long', { clipped: true });
    renderAt(<AnalyzerForm />);
    await userEvent.upload(fileInput(), shot());
    expect(await screen.findByText(/longer than the limit/)).toBeInTheDocument();
  });

  it('shows the reason when an image cannot be used, and leaves the box alone', async () => {
    extract.mockRejectedValue(new OcrError('no_text', 'No text was found in that image. Try a sharper screenshot.'));
    renderAt(<AnalyzerForm />);
    await userEvent.type(textbox(), 'keep me');

    await userEvent.upload(fileInput(), shot());

    expect(await screen.findByRole('alert')).toHaveTextContent('No text was found in that image.');
    expect(textbox().value).toBe('keep me');
  });

  it('shows progress and lets the user cancel', async () => {
    extract.mockImplementation(
      (_file: File, options: { onProgress: (p: unknown) => void; signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.onProgress({ stage: 'reading', progress: 0.42 });
          options.signal.addEventListener('abort', () => {
            reject(new DOMException('cancelled', 'AbortError'));
          });
        }),
    );
    renderAt(<AnalyzerForm />);
    await userEvent.upload(fileInput(), shot());

    expect(await screen.findByText('Reading text… 42%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read text from a screenshot' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await vi.waitFor(() => {
      expect(screen.queryByText('Reading text… 42%')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument(); // a cancel is not an error
    expect(textbox().value).toBe('');
  });

  describe('pasting', () => {
    it('reads a pasted screenshot', async () => {
      ok('Pasted image text');
      renderAt(<AnalyzerForm />);

      fireEvent.paste(textbox(), { clipboardData: { files: [shot()], getData: () => '' } });

      await screen.findByText(/Text added from the image/);
      expect(textbox().value).toBe('Pasted image text');
    });

    it('leaves ordinary text pastes alone', () => {
      renderAt(<AnalyzerForm />);
      fireEvent.paste(textbox(), { clipboardData: { files: [], getData: () => 'plain' } });
      expect(extract).not.toHaveBeenCalled();
    });

    it('ignores pasted files that are not images', () => {
      renderAt(<AnalyzerForm />);
      fireEvent.paste(textbox(), {
        clipboardData: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })], getData: () => '' },
      });
      expect(extract).not.toHaveBeenCalled();
    });
  });

  it('clearing the box also clears the import notice', async () => {
    ok();
    renderAt(<AnalyzerForm />);
    await userEvent.upload(fileInput(), shot());
    await screen.findByText(/Text added from the image/);

    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));

    expect(screen.queryByText(/Text added from the image/)).not.toBeInTheDocument();
  });
});
